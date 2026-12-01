/**
 * @hyzyn/dsh-tty — SFTP 文件传输（0.7.0）。
 *
 * 懒连接池：按「解析后的 SshSpec 签名」缓存 ssh2 Client + SFTPWrapper，首次操作
 * 才建连，空闲 SFTP_IDLE_MS 由 unref 定时器回收；连接 error/close 即丢弃条目，
 * 下次操作自动重连（不做后台重连循环——SFTP 没有常驻监听需求，与隧道不同；
 * 解析 spec 由调用方每次传入，连接簿凭证热改后天然生效）。
 *
 * 连接建立复用 prepareSshConnect（含跳板机）——TOFU 与终端会话、
 * 隧道共用同一 HostKeyStore，指纹变更同样拒绝且文案一致；password 认证挂
 * keyboard-interactive 自动应答（同 spawnSsh，很多服务端只开这个）。
 *
 * 文件操作走 SFTPWrapper：目录列表（realpath 解析 home）/ stat / mkdir
 * （parents:true 逐级补齐，0.8.0）/ rename / remove（目录递归 = readdir
 * 深度优先 unlink + rmdir）/ tree（递归列举，0.8.0）/ 上传下载直接给流
 * （HTTP 路由 pipe，不整文件进内存）。不计入 maxSessions 名额
 * （同端口转发）；SFTP 的权限边界与 SSH 终端登录一致（同一账号）。
 */
import { Client } from 'ssh2';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat as fsLstat, mkdir as fsMkdir, readdir as fsReaddir, rm as fsRm, stat as fsStat } from 'node:fs/promises';
import { basename, dirname, join as pathJoin } from 'node:path';
import { PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { prepareSshConnect, proxyFailureSuffix, sshTarget } from './ssh.js';
/** 连接空闲回收阈值：窗口内无任何操作即断开（下次操作自动重连）。 */
const SFTP_IDLE_MS = 120_000;
/** 扫描周期。 */
const SFTP_SWEEP_MS = 30_000;
/**
 * 这条连接现在能不能被空闲回收（导出仅供单测）。
 *
 * **判据是「连接上有没有活着的流」，不只是「上次 acquire 是多久以前」**——0.41.5 的用户现场
 * 就是只看后者：一个 659 MB 的下载只 acquire 一次、流要流好几分钟，而 120s 的回收定时器
 * 在传输中途把连接掐了，客户端看到的是「下载失败：No response from server」。
 * 把 `active > 0` 当成不可回收，等于把「空闲」的定义从「最近一次调用」拉回到「真的没事干」。
 */
export function isConnectionReapable(input) {
    if (Number(input.active) > 0)
        return false;
    const idleMs = Number.isFinite(input.idleMs) ? Number(input.idleMs) : SFTP_IDLE_MS;
    return input.now - input.lastUsed > idleMs;
}
/** 分片孤儿回收阈值：比这更老的 `.dsh-part-*` 视为崩溃残留，下次上传同目录时顺手清理。 */
const STALE_PART_MS = 24 * 60 * 60 * 1000;
/**
 * remove 的路径护栏（0.19.0，纵深防御）：递归删除按账号权限生效、无二次确认、
 * 无干跑——根目录 / home / 纯相对跳跃段一次调用就是整树删除。挂在 SftpManager
 * 层而非只在 agent 工具层，loopback 上的构造请求（面板路由透传原始 path）同样
 * 被拦；「必然是误操作」的形态才拒，具体某个子目录仍由调用方负责。
 */
export function assertRemovableRemotePath(raw) {
    const path = raw.trim();
    if (path === '')
        throw new Error('path 必须是非空字符串');
    if (path === '/' || path.replace(/\/+$/, '') === '')
        throw new Error('拒绝删除：path 指向根目录（整树删除不可恢复）');
    if (path === '~' || path.startsWith('~/') || path.replace(/\/+$/, '') === '/home') {
        throw new Error('拒绝删除：path 指向 home 目录（~）——如确需删除其中内容，请指定具体子路径');
    }
    const segments = path.replace(/\/+$/, '').split('/').filter((seg) => seg !== '');
    if (segments.some((seg) => seg === '.' || seg === '..')) {
        throw new Error('拒绝删除：path 含 . / .. 相对段（按服务端语义会解析到意外位置）——请先解析出绝对路径');
    }
    return path;
}
/** OpenSSH 等 server 的 readdir 会带回 '.'/'..'：目录列表与递归删除都要跳过。 */
const DOT_ENTRIES = new Set(['.', '..']);
/**
 * SFTP 失败文案：`<动作> <对象>: <原因>`。
 *
 * 为什么必须带对象（D59）：agent 常把 sftp_list 当「这个路径存不存在」的探测用，
 * 批量调用时只看到「读取目录失败: No such file」根本判断不出是哪一条失败——只能靠
 * 事件序号回推。path / from→to 就在各调用点作用域里，没有理由不带。
 *
 * ssh2 把 SFTP 状态码挂在 `err.code` 上（SFTP.js `err.code = errorCode`）：
 * NO_SUCH_FILE / PERMISSION_DENIED 单独点明，省得调用方从英文 errno 里猜语义。
 */
function sftpFail(action, target, error, note = '') {
    const code = typeof error === 'object' && error !== null ? error.code : undefined;
    const reason = error instanceof Error ? error.message : String(error);
    const detail = code === 2 ? '不存在（NO_SUCH_FILE）' : code === 3 ? '权限不足（PERMISSION_DENIED）' : reason;
    return new Error(`${action} ${target}: ${detail}${note}`);
}
/** 远程路径拼接（POSIX 语义；本机路径拼接用 node:path）。 */
function joinRemotePath(base, name) {
    return (base.endsWith('/') ? base : base + '/') + name;
}
function throwIfCanceled(options) {
    if (options?.signal?.aborted === true)
        throw new TransferCanceledError();
}
/** 取消信号：不是「失败」，单独一类以便任务终态区分 canceled / error。 */
class TransferCanceledError extends Error {
    constructor() {
        super('传输已取消');
        this.name = 'TransferCanceledError';
    }
}
function signatureOf(spec) {
    return JSON.stringify(spec);
}
export class SftpManager {
    logger;
    store;
    conns = new Map();
    sweeper = null;
    jobs = new Map();
    constructor(logger, store) {
        this.logger = logger;
        this.store = store;
    }
    /** 插件卸载：关定时器与全部连接（幂等）。 */
    disposeAll() {
        if (this.sweeper !== null) {
            clearInterval(this.sweeper);
            this.sweeper = null;
        }
        for (const rt of this.conns.values())
            this.close(rt);
        this.conns.clear();
        // 在途直传任务一并中止（防止卸载后还在写远端/本机）
        for (const entry of [...this.jobs.values()])
            entry.cancel();
        this.jobs.clear();
    }
    /* -------------------------------------------------------------- */
    /* 文件操作                                                        */
    /* -------------------------------------------------------------- */
    /** 目录列表；path 为空时 realpath('.') 解析登录 home 并回传实际路径。 */
    async list(spec, path) {
        const sftp = await this.acquire(spec);
        const trimmed = path.trim();
        const resolved = trimmed === '' ? await this.realpath(sftp, '.') : trimmed;
        // OpenSSH 等 server 的 readdir 会带回 '.'/'..'，客户端 UI 自绘「上级目录」行，这里过滤防重复
        const raw = (await this.readdir(sftp, resolved)).filter((item) => !DOT_ENTRIES.has(item.filename));
        const entries = raw.map((item) => ({
            name: item.filename,
            isDir: item.attrs.isDirectory(),
            isFile: item.attrs.isFile(),
            isSymlink: item.attrs.isSymbolicLink(),
            size: Number(item.attrs.size ?? 0),
            mtime: Number(item.attrs.mtime ?? 0) * 1000,
        }));
        entries.sort((a, b) => {
            const kindDiff = (a.isDir ? 0 : 1) - (b.isDir ? 0 : 1);
            if (kindDiff !== 0)
                return kindDiff;
            return a.name.localeCompare(b.name);
        });
        return { path: resolved, entries };
    }
    /**
     * 创建目录。parents:true 时等效 mkdir -p（自底向上）：先直接建目标，
     * 失败且目标确不存在时向最近的祖先逐级补齐——不从文件系统根逐级 stat
     * （往返少，也不要求对中间层级有探测权限）；「已存在且是目录」视为
     * 成功，同名非目录明确报错；补齐后重试仍失败再兜底 stat 防并发竞态。
     */
    async mkdir(spec, path, parents = false) {
        const sftp = await this.acquire(spec);
        const target = path.trim().replace(/\/+$/, '');
        if (target === '')
            throw new Error('创建目录失败: 路径不能为空');
        if (!parents) {
            await this.mkdirOne(sftp, target);
            return;
        }
        const isAbsolute = target.startsWith('/');
        const segments = target.split('/').filter((seg) => seg !== '' && seg !== '.');
        if (segments.length === 0)
            return; // 根目录本身总是存在的
        const join = (depth) => {
            const prefix = segments.slice(0, depth).join('/');
            return isAbsolute ? '/' + prefix : prefix;
        };
        const ensure = async (depth) => {
            const current = join(depth);
            try {
                await this.mkdirOne(sftp, current);
                return;
            }
            catch (firstError) {
                const existing = await this.statQuiet(sftp, current);
                if (existing !== null) {
                    if (existing.isDirectory())
                        return;
                    throw new Error(`创建目录失败: ${current} 已存在且不是目录`);
                }
                if (depth > 1) {
                    await ensure(depth - 1);
                    try {
                        await this.mkdirOne(sftp, current);
                        return;
                    }
                    catch {
                        /* 落到兜底 stat（并发创建等竞态） */
                    }
                    const raced = await this.statQuiet(sftp, current);
                    if (raced !== null && raced.isDirectory())
                        return;
                }
                throw firstError;
            }
        };
        await ensure(segments.length);
    }
    /**
     * 递归列举（agent sftp_tree 用）：深度优先、目录优先（与 list 同排序），
     * maxDepth（1~8，默认 3）限层、maxEntries（1~2000，默认 500）限条数，
     * 超限置 truncated；符号链接不跟随（防环），仅作条目呈现；读取失败的
     * 子目录记入 errors（权限等）并继续。
     */
    async tree(spec, path, options = {}) {
        const maxDepth = Math.max(1, Math.min(8, Number.isInteger(options.maxDepth) ? options.maxDepth : 3));
        const maxEntries = Math.max(1, Math.min(2000, Number.isInteger(options.maxEntries) ? options.maxEntries : 500));
        const sftp = await this.acquire(spec);
        const trimmed = path.trim();
        const root = trimmed === '' ? await this.realpath(sftp, '.') : trimmed === '/' ? '/' : trimmed.replace(/\/+$/, '');
        const entries = [];
        const errors = [];
        let truncated = false;
        const walk = async (dir, depth, isRoot = false) => {
            let list;
            try {
                list = (await this.readdir(sftp, dir)).filter((item) => !DOT_ENTRIES.has(item.filename));
            }
            catch (error) {
                // 请求的根目录读不到（不存在/权限）→ 明确报错；子目录失败记入 errors 继续
                if (isRoot)
                    throw sftpFail('读取目录失败', dir, error);
                errors.push({ path: dir, message: error instanceof Error ? error.message : String(error) });
                return;
            }
            list.sort((a, b) => {
                const kindDiff = (a.attrs.isDirectory() ? 0 : 1) - (b.attrs.isDirectory() ? 0 : 1);
                if (kindDiff !== 0)
                    return kindDiff;
                return a.filename.localeCompare(b.filename);
            });
            for (const item of list) {
                if (entries.length >= maxEntries) {
                    truncated = true;
                    return;
                }
                const isDir = item.attrs.isDirectory();
                const isSymlink = item.attrs.isSymbolicLink();
                entries.push({
                    path: dir.endsWith('/') ? dir + item.filename : dir + '/' + item.filename,
                    name: item.filename,
                    depth,
                    isDir,
                    size: Number(item.attrs.size ?? 0),
                    mtime: Number(item.attrs.mtime ?? 0) * 1000,
                });
                if (isDir && !isSymlink) {
                    if (depth + 1 > maxDepth) {
                        truncated = true;
                        continue;
                    }
                    await walk(dir.endsWith('/') ? dir + item.filename : dir + '/' + item.filename, depth + 1);
                }
            }
        };
        await walk(root, 1, true);
        return { path: root, entries, truncated, errors: errors.slice(0, 10) };
    }
    async rename(spec, from, to) {
        const sftp = await this.acquire(spec);
        await new Promise((resolve, reject) => {
            sftp.rename(from.trim(), to.trim(), (error) => (error != null ? reject(sftpFail('重命名失败', `${from.trim()} → ${to.trim()}`, error)) : resolve()));
        });
    }
    /**
     * 删除文件 / 目录。目录不带 recursive 时走 rmdir（非空会明确报错）；
     * 带 recursive 时 readdir 深度优先逐个 unlink/rmdir。符号链接一律按
     * 文件 unlink（不跟随）。入口过 assertRemovableRemotePath 护栏（根目录 /
     * home / 相对跳跃段直接拒绝——agent 工具与面板 HTTP 路由共用本方法）。
     */
    async remove(spec, path, recursive) {
        const sftp = await this.acquire(spec);
        await this.removeEntry(sftp, assertRemovableRemotePath(path), recursive);
    }
    /**
     * 下载：返回只读流（路由负责 pipe 到 HTTP 响应与销毁）。
     * 先 stat 探测（0.19.0）：「路径不存在 / 是目录」在这里变成明确报错——
     * 此前 stat 失败被吞、路由已 writeHead(200)，客户端见 res.ok===true 后以
     * TypeError 断流收场，状态行只剩「Failed to fetch」这类无信息文案。
     */
    async openDownload(spec, path, options) {
        const sftp = await this.acquire(spec);
        const target = path.trim();
        const stats = await new Promise((resolve, reject) => {
            sftp.stat(target, (error, found) => (error != null ? reject(new Error(`远程路径不存在或不可访问: ${target}（${error.message}）`)) : resolve(found)));
        });
        if (stats.isDirectory())
            throw new Error(`${target} 是目录：单文件下载不支持目录，请用面板双栏「← 传输」或先打包`);
        const size = stats.isFile() ? Number(stats.size ?? 0) : null;
        const stream = options?.offset !== undefined && options.offset > 0
            ? sftp.createReadStream(target, { start: options.offset })
            : sftp.createReadStream(target);
        // 在途期间占住连接：否则 120s 的回收定时器会在传输中途把它掐掉（0.41.5 用户现场）
        const release = this.retain(spec);
        stream.once('close', release);
        return { stream, size };
    }
    /**
     * 上传：返回可写流与完成信号（路由 pipe 请求体，await done 后回包）。
     *
     * 覆盖写原子化（0.19.0）：`flags:'w'` 直接写目标会先截断原文件，途中任何
     * 失败（磁盘满 / 权限变化 / 通道断 / 客户端断连）都留下「原文件被毁 + 半截
     * 新文件」。改为写同目录临时分片 `.dsh-part-<uuid>`，流正常收尾后 posix-rename
     * （不支持该扩展的 server 退 unlink+rename）覆盖目标；失败 / 取消统一清理
     * 分片，原文件全程不受影响。done 只在分片真正落盘（rename 成功）后 resolve。
     */
    async openUpload(spec, path, append = false) {
        const sftp = await this.acquire(spec);
        const target = path.trim();
        if (append) {
            const stream = sftp.createWriteStream(target, { flags: 'a' });
            stream.once('close', this.retain(spec)); // retain 先占住、返回值是关闭时的释放函数
            const done = this.streamDone(stream, () => { }, target);
            done.catch(() => { });
            return { stream, done, writePath: target };
        }
        const partPath = `${target}.dsh-part-${randomUUID()}`;
        // 顺手回收崩溃残留（0.19.0）：进程崩溃 / 断电时 dropPart 来不及执行，远端会
        // 留下 `.dsh-part-*` 孤儿。只清同目标前缀且超过 STALE_PART_MS 的（并发中的
        // 新分片不受影响）；readdir/unlink 失败静默——清理是尽力而为。
        void this.reapStaleParts(sftp, target);
        const stream = sftp.createWriteStream(partPath, { flags: 'w' });
        stream.once('close', this.retain(spec));
        const done = new Promise((resolve, reject) => {
            let settled = false;
            const dropPart = () => {
                // 分片清理是尽力而为：失败只留日志（下一次覆盖写不受影响）
                sftp.unlink(partPath, (error) => {
                    if (error !== undefined && error !== null) {
                        this.logger.warn(`[dsh-tty] sftp 分片清理失败（${partPath}）: ${error.message}`);
                    }
                });
            };
            stream.on('error', (error) => {
                settled = true;
                dropPart();
                reject(sftpFail('上传写入失败', target, error));
            });
            stream.on('close', () => {
                if (settled)
                    return;
                settled = true;
                // 「写入完整」判据 = writableEnded（调用方走过 end()）。ssh2 的
                // WriteStream 在 _final 里先 destroy 再 cb，'finish' 事件不会发出；
                // 而它的 'close' 在正常路径上要等 server ack handle close 才发——
                // 未 end 就 destroy（取消 / 管线中止）时 writableEnded 为 false，
                // 据此区分「完整收尾」与「半途而废」，绝不把半截分片 rename 覆盖目标。
                if (stream.writableEnded !== true) {
                    dropPart();
                    reject(new Error('上传中断（连接断开或流被销毁），目标原文件未受影响'));
                    return;
                }
                this.renameOverwrite(sftp, partPath, target).then(resolve, (error) => {
                    dropPart();
                    reject(error);
                });
            });
        });
        // 必挂一个 no-op 分支：客户端中断 / 取消会让流以 destroy 收尾（不是正常
        // close），done 随之 reject——调用方可能已走别的路径返回，此时这个
        // rejection 无人处理会变成 unhandled rejection 并拖垮宿主进程。
        // 挂 handler 不改变语义：await done 仍会拿到同一个 rejection。
        done.catch(() => { });
        return { stream, done, writePath: partPath };
    }
    /**
     * 同目录崩溃残留分片回收：`<basename>.dsh-part-*` 且 mtime 超过阈值才删
     * （并发上传的新分片 mtime 很新，不会被误删）；一切失败静默。
     */
    async reapStaleParts(sftp, target) {
        try {
            const dir = dirname(target);
            const prefix = `${basename(target)}.dsh-part-`;
            const list = await new Promise((resolve) => {
                sftp.readdir(dir, (error, found) => (error !== undefined ? resolve([]) : resolve(found)));
            });
            const now = Date.now();
            for (const entry of list) {
                if (!entry.filename.startsWith(prefix))
                    continue;
                const age = now - Number(entry.attrs.mtime ?? 0) * 1000;
                if (age < STALE_PART_MS)
                    continue;
                sftp.unlink(joinRemotePath(dir, entry.filename), () => { });
                this.logger.info(`[dsh-tty] sftp 清理崩溃残留分片（${joinRemotePath(dir, entry.filename)}，${String(Math.round(age / 3600_000))}h 前）`);
            }
        }
        catch {
            /* 清理是尽力而为 */
        }
    }
    /** WriteStream 的 done Promise（close 即 resolve，error reject）；onClose 钩子供覆盖写路径塞落盘逻辑。 */
    streamDone(stream, onClose, target) {
        return new Promise((resolve, reject) => {
            stream.on('error', (error) => {
                reject(sftpFail('上传写入失败', target, error));
            });
            stream.on('close', () => {
                onClose();
                resolve();
            });
        });
    }
    /**
     * 覆盖落盘：优先 posix-rename@openssh.com（原子覆盖，OpenSSH 系全支持）；
     * server 不支持该扩展时退 unlink+rename——窗口极小（新内容已在分片里完整
     * 落盘），不会出现「截断后写一半」的旧问题。
     */
    renameOverwrite(sftp, from, to) {
        return new Promise((resolve, reject) => {
            const posix = sftp.ext_openssh_rename;
            if (typeof posix !== 'function') {
                fallback();
                return;
            }
            try {
                // 不支持 posix-rename 的 server：ssh2 会**同步 throw**（而非回调错误）
                posix.call(sftp, from, to, (error) => {
                    if (error === undefined || error === null) {
                        resolve();
                        return;
                    }
                    fallback();
                });
            }
            catch {
                fallback();
            }
            function fallback() {
                sftp.unlink(to, () => {
                    sftp.rename(from, to, (renameError) => {
                        if (renameError != null)
                            reject(new Error(`落盘失败（rename ${from} → ${to}）: ${renameError.message}`));
                        else
                            resolve();
                    });
                });
            }
        });
    }
    /* -------------------------------------------------------------- */
    /* 双栏直传（0.9.0，0.12.0 任务化 + 可取消）：本机路径 ↔ 远程路径      */
    /* -------------------------------------------------------------- */
    /**
     * 本机文件 / 目录 → 远程（双栏「→ 传输」）。目录递归建目录后逐个上传；
     * 同名文件直接覆盖（openUpload 走临时分片 + rename，见其注释）。不经过
     * 浏览器，字节不出宿主进程。signal 中止时销毁读写流并清理半截的远程
     * 分片（删除失败只记日志）。
     *
     * 符号链接：根路径按用户显式选择跟随（fsStat）；子项一律跳过（含指到
     * 文件的链接）——`current -> .` 这类环会让递归永不收敛，直到 ENAMETOOLONG
     * 或磁盘灌满；depth 兜底只为防未来的回归，不是主防线。
     */
    async uploadFromLocal(spec, localPath, remotePath, options, depth = 0) {
        const root = localPath.trim();
        if (root === '')
            throw new Error('本机路径为空（目录尚未定位）——拒绝按宿主进程 cwd 解析');
        if (remotePath.trim() === '')
            throw new Error('远程路径为空（目录尚未定位）——拒绝按登录目录解析');
        const info = await fsStat(root).catch(() => {
            throw new Error('本机路径不存在: ' + root);
        });
        throwIfCanceled(options);
        if (info.isDirectory()) {
            if (depth >= 100)
                throw new Error('目录嵌套过深（≥100 层），已停止传输: ' + root);
            await this.mkdir(spec, remotePath, true);
            const children = await fsReaddir(root, { withFileTypes: true });
            for (const child of children) {
                if (child.isSymbolicLink())
                    continue;
                throwIfCanceled(options);
                await this.uploadFromLocal(spec, pathJoin(root, child.name), joinRemotePath(remotePath, child.name), options, depth + 1);
            }
            return;
        }
        if (!info.isFile())
            throw new Error('不支持传输的文件类型: ' + root);
        const label = basename(root);
        options?.onFile?.(label);
        const { stream, done, writePath } = await this.openUpload(spec, remotePath, false);
        try {
            await this.pipeCounted(createReadStream(root), stream, options);
        }
        catch (error) {
            // 取消：pipeline 已收尾（写流随之销毁），此时删分片才不会有写入竞态。
            // 不 await done——被 destroy 打断的写流不会走正常 close，等它只会挂住。
            if (options?.signal?.aborted === true) {
                await this.deleteRemoteQuiet(spec, writePath);
                throw new TransferCanceledError();
            }
            throw new Error(`上传失败（${label}）: ${error instanceof Error ? error.message : String(error)}`);
        }
        await done;
    }
    /**
     * 远程文件 / 目录 → 本机（双栏「← 传输」）。目录递归建本地目录后逐个下载；
     * 同名文件直接覆盖（'w' 写流）。符号链接不作为目录下钻（readdir attrs 的
     * isDirectory 跟随 isSymbolicLink 才算目录）——防 `current -> .` 环；根路径
     * 是链接时按文件下载（读取跟随目标，指向目录则传输报错）。
     * signal 中止时销毁读写流并删除半截的本机文件（删除失败只记日志）。
     */
    async downloadToLocal(spec, remotePath, localPath, options, depth = 0) {
        const target = remotePath.trim();
        if (target === '')
            throw new Error('远程路径为空（目录尚未定位）——拒绝按登录目录解析');
        if (localPath.trim() === '')
            throw new Error('本机路径为空（目录尚未定位）——拒绝按宿主进程 cwd 解析');
        const sftp = await this.acquire(spec);
        const stats = await new Promise((resolve, reject) => {
            sftp.lstat(target, (error, found) => (error != null ? reject(new Error(`远程路径不存在: ${target}（${error.message}）`)) : resolve(found)));
        });
        throwIfCanceled(options);
        if (stats.isDirectory() && !stats.isSymbolicLink()) {
            if (depth >= 100)
                throw new Error('远程目录嵌套过深（≥100 层），已停止传输: ' + target);
            await fsMkdir(localPath, { recursive: true });
            const list = await this.list(spec, target);
            for (const entry of list.entries) {
                if (DOT_ENTRIES.has(entry.name))
                    continue;
                // 子项里的符号链接一律跳过（含指到文件的）：本侧无法原样重建链接，
                // 跟随又有目录环风险——与上传方向（rsync 默认）语义对齐
                if (entry.isSymlink)
                    continue;
                throwIfCanceled(options);
                await this.downloadToLocal(spec, joinRemotePath(target, entry.name), pathJoin(localPath, entry.name), options, depth + 1);
            }
            return;
        }
        await fsMkdir(dirname(localPath), { recursive: true });
        const label = basename(target);
        options?.onFile?.(label);
        const { stream } = await this.openDownload(spec, target);
        try {
            await this.pipeCounted(stream, createWriteStream(localPath), options);
        }
        catch (error) {
            /*
             * 取消**与失败**都要删掉半截本机文件（0.41.5，用户现场）：此前只在取消时清，
             * 断线 / 服务端无响应的失败会留下一个与真文件同名的残缺文件——用户很容易把它
             * 当成下好的包（他截图里下一个同名文件直接变成了 `… (1).tar`，就是前一次的残骸）。
             * 删除是安全的：下载目标要么是 unique 出的新名字，要么本来就要被覆盖（已被截断）。
             */
            await fsRm(localPath, { force: true }).catch(() => {
                /* 半截文件清理是尽力而为 */
            });
            if (options?.signal?.aborted === true)
                throw new TransferCanceledError();
            throw new Error(`下载失败（${label}）: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /**
     * 带字节计数与取消感知的 pipe：source→sink 之间插一个 PassThrough 只做
     * 「数了就转发」；取消时 destroy 它——pipeline 随即结束并销毁两端流，
     * 不留悬挂的 SFTP 句柄，也不会误报成「传输失败」。
     * abort 监听器在管道收尾时摘除：signal 是整个任务共用的（每个文件都挂
     * 一个），不摘的话 N 文件 = N 个常驻监听器，取消时 N 个已结束的 meter
     * 齐刷刷被 destroy（Node 会报 MaxListenersExceededWarning）。
     */
    async pipeCounted(source, sink, options) {
        if (options === undefined || (options.signal === undefined && options.onBytes === undefined)) {
            await pipeline(source, sink);
            return;
        }
        const meter = new PassThrough();
        if (options.onBytes !== undefined) {
            const onBytes = options.onBytes;
            meter.on('data', (chunk) => onBytes(chunk.length));
        }
        let detachAbort = null;
        if (options.signal !== undefined) {
            const signal = options.signal;
            if (signal.aborted) {
                meter.destroy();
            }
            else {
                const abort = () => {
                    meter.destroy();
                };
                signal.addEventListener('abort', abort, { once: true });
                detachAbort = () => signal.removeEventListener('abort', abort);
            }
        }
        try {
            await pipeline(source, meter, sink);
        }
        finally {
            detachAbort?.();
        }
    }
    /** 删远端文件（取消后的半截清理）：失败只记日志，不影响取消本身。 */
    async deleteRemoteQuiet(spec, path) {
        try {
            const sftp = await this.acquire(spec);
            await new Promise((resolve) => {
                sftp.unlink(path.trim(), () => resolve());
            });
        }
        catch (error) {
            this.logger.warn(`[dsh-tty] sftp 半截文件清理失败（${path}）: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /**
     * 预扫描总字节数（直传进度分母）：目录递归累加文件大小，只数「源头一侧」
     * ——up 数本机、down 数远程（对侧尚未创建，数不到也不该数）。目的是让
     * 进度条有真实百分比：纯统计（不搬运），单项失败按 0 计、不阻断传输。
     * 与传输本体同一套符号链接规则（子项跳过）+ 取消检查——统计也会走环。
     */
    async estimateBytes(spec, direction, localPath, remotePath, options, depth = 0) {
        try {
            if (depth >= 100)
                return 0;
            if (direction === 'up') {
                const info = await fsStat(localPath);
                if (!info.isDirectory())
                    return info.isFile() ? info.size : 0;
                let total = 0;
                const children = await fsReaddir(localPath, { withFileTypes: true });
                for (const child of children) {
                    if (child.isSymbolicLink())
                        continue;
                    throwIfCanceled(options);
                    total += await this.estimateBytes(spec, direction, pathJoin(localPath, child.name), joinRemotePath(remotePath, child.name), options, depth + 1);
                }
                return total;
            }
            const sftp = await this.acquire(spec);
            const stats = await new Promise((resolve) => {
                sftp.stat(remotePath, (error, found) => (error != null ? resolve(null) : resolve(found)));
            });
            if (stats === null)
                return 0;
            if (!stats.isDirectory())
                return Number(stats.size ?? 0);
            let total = 0;
            const list = await this.list(spec, remotePath).catch(() => ({ entries: [] }));
            for (const entry of list.entries) {
                if (DOT_ENTRIES.has(entry.name) || entry.isSymlink)
                    continue;
                throwIfCanceled(options);
                total += await this.estimateBytes(spec, direction, pathJoin(localPath, entry.name), joinRemotePath(remotePath, entry.name), options, depth + 1);
            }
            return total;
        }
        catch (error) {
            if (error instanceof TransferCanceledError)
                throw error;
            /* 统计是尽力而为：失败退化为不定进度，不影响传输本身 */
            return 0;
        }
    }
    /**
     * 下载目标撞名时挑一个不覆盖已有文件的路径（0.41.3）：
     * `name` 存在就试 `name (1)`、`name (2)`…，扩展名放在编号之后（`.env` 这类点开头不拆）。
     * 100 次还撞就抛错——那说明目录里同名文件已经很可疑，不该继续加编号。
     *
     * 判「已存在」用 `lstat` 而不是 `stat`：**悬空的符号链接**也得算占用
     * （`createWriteStream` 会顺着链接写到别处去）。
     */
    async uniqueLocalPath(target) {
        const dir = dirname(target);
        const name = basename(target);
        const dot = name.lastIndexOf('.');
        const stem = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '';
        for (let index = 0; index < 100; index += 1) {
            const candidate = index === 0 ? target : pathJoin(dir, `${stem} (${String(index)})${ext}`);
            const taken = await fsLstat(candidate).then(() => true).catch(() => false);
            if (!taken)
                return candidate;
        }
        throw new Error(`目标目录里同名文件太多，已停止: ${target}`);
    }
    /** 开一个可取消的直传任务（路由 /transfer 的 start 分支）。 */
    startTransfer(spec, direction, localPath, remotePath, options) {
        const job = {
            id: randomUUID(),
            direction,
            localPath,
            remotePath,
            bytes: 0,
            total: 0,
            current: '',
            state: 'running',
        };
        const controller = new AbortController();
        this.jobs.set(job.id, { job, cancel: () => controller.abort() });
        const transferOptions = {
            signal: controller.signal,
            onFile: (name) => {
                job.current = name;
            },
            onBytes: (delta) => {
                job.bytes += delta;
            },
        };
        void (async () => {
            try {
                if (options?.unique === true && direction === 'down') {
                    job.localPath = await this.uniqueLocalPath(localPath);
                }
                job.total = await this.estimateBytes(spec, direction, job.localPath, remotePath, transferOptions);
                if (direction === 'up')
                    await this.uploadFromLocal(spec, localPath, remotePath, transferOptions);
                else
                    await this.downloadToLocal(spec, remotePath, job.localPath, transferOptions);
                job.state = 'done';
            }
            catch (error) {
                job.state = controller.signal.aborted ? 'canceled' : 'error';
                job.error = error instanceof Error ? error.message : String(error);
            }
            finally {
                // 终态保留 60s 供客户端最后一次轮询取到结果，之后自动回收
                setTimeout(() => this.jobs.delete(job.id), 60_000).unref?.();
            }
        })();
        return job;
    }
    /** 任务快照（路由 /transfer?job=<id> 轮询）。 */
    getTransfer(id) {
        return this.jobs.get(id)?.job;
    }
    /** 中止任务（路由 /transfer 的 cancel 分支）；已终态的任务返回 undefined。 */
    cancelTransfer(id) {
        const entry = this.jobs.get(id);
        if (entry === undefined)
            return undefined;
        if (entry.job.state === 'running')
            entry.cancel();
        return entry.job;
    }
    /* -------------------------------------------------------------- */
    /* 连接池                                                          */
    /* -------------------------------------------------------------- */
    /** 取（或建立）该 spec 的 SFTP 通道；连接断开的旧条目在此处自动重建。 */
    async acquire(spec) {
        this.ensureSweeper();
        const signature = signatureOf(spec);
        const existing = this.conns.get(signature);
        if (existing !== undefined) {
            existing.lastUsed = Date.now();
            return existing.sftp;
        }
        const conn = new Client();
        let sftp;
        let bastion = null;
        let proxy = null;
        let target = sshTarget(spec);
        try {
            // 与终端/隧道/探针共用同一条准备路径：跳板机 / 代理命令只在 prepareSshConnect 里拨一次
            const prepared = await prepareSshConnect({ spec, store: this.store, logger: this.logger });
            const connectConfig = prepared.connectConfig;
            const policy = prepared.policy;
            bastion = prepared.bastion;
            proxy = prepared.proxy;
            target = prepared.target;
            // password 认证挂 keyboard-interactive 自动应答（同 spawnSsh；
            // tryKeyboard 只在 password 分支置位，见 buildConnectConfig）
            if (connectConfig.tryKeyboard === true) {
                const password = connectConfig.password ?? '';
                conn.on('keyboard-interactive', (_name, _instructions, _lang, _prompts, finishKb) => {
                    finishKb([password]);
                });
            }
            await new Promise((resolve, reject) => {
                let settled = false;
                conn.on('ready', () => {
                    settled = true;
                    resolve();
                });
                conn.on('error', (error) => {
                    if (!settled) {
                        settled = true;
                        const mismatch = policy.mismatchMessage();
                        reject(new Error(mismatch ?? `SSH 连接失败（${target}）: ${error.message}${proxyFailureSuffix(proxy)}`));
                    }
                    else {
                        this.logger.warn(`[dsh-tty] sftp ${target} 连接错误: ${error.message}`);
                    }
                });
                conn.on('close', () => {
                    // 连接断开：丢弃池内条目，下次操作自动重连。
                    // **必须走 close(rt) 而不是只 delete**（**D65**）：跳板机 / 代理命令是「另一条连接 / 另一个进程」，
                    // 只摘池条目会把它们留在原地（前者靠 keepalive 一直挂着、后者变常驻孤儿）。
                    const rt = this.conns.get(signature);
                    if (rt !== undefined && rt.conn === conn) {
                        this.conns.delete(signature);
                        this.close(rt);
                    }
                });
                try {
                    conn.connect(connectConfig);
                }
                catch (error) {
                    reject(error instanceof Error ? error : new Error(String(error)));
                }
            });
            sftp = await new Promise((resolve, reject) => {
                conn.sftp((error, channel) => {
                    if (error !== undefined && error !== null)
                        reject(new Error(`sftp channel 打开失败: ${error.message}`));
                    else
                        resolve(channel);
                });
            });
        }
        catch (error) {
            try {
                conn.end();
            }
            catch {
                /* 未建立 */
            }
            try {
                bastion?.end();
            }
            catch {
                /* 未建立 */
            }
            proxy?.dispose();
            proxy = null;
            throw error;
        }
        this.logger.info(`[dsh-tty] sftp ${target} 就绪`);
        const rt = { spec, signature, conn, bastion, proxy, sftp, lastUsed: Date.now(), active: 0 };
        this.conns.set(signature, rt);
        return sftp;
    }
    ensureSweeper() {
        if (this.sweeper !== null)
            return;
        this.sweeper = setInterval(() => {
            const now = Date.now();
            for (const [signature, rt] of [...this.conns.entries()]) {
                // 在途传输占着这条连接：它不是「空闲」，不管 lastUsed 多旧都不许回收（0.41.5）
                if (!isConnectionReapable({ now, lastUsed: rt.lastUsed, active: rt.active }))
                    continue;
                this.logger.info(`[dsh-tty] sftp ${sshTarget(rt.spec)} 空闲回收`);
                this.conns.delete(signature);
                this.close(rt);
            }
        }, SFTP_SWEEP_MS);
        this.sweeper.unref?.();
    }
    /**
     * 登记「这条连接被一条流占用」，返回流关闭时要调的释放函数（0.41.5）。
     * 返回值幂等：'close' / 'error' 各来一次也不会把计数减成负的。
     */
    retain(spec) {
        const rt = this.conns.get(signatureOf(spec));
        if (rt === undefined)
            return () => { };
        rt.active += 1;
        let released = false;
        return () => {
            if (released)
                return;
            released = true;
            rt.active = Math.max(0, rt.active - 1);
            // 流刚结束：把空闲计时从这一刻重新算，避免「收尾后立刻被回收」
            rt.lastUsed = Date.now();
        };
    }
    close(rt) {
        try {
            rt.conn.end();
        }
        catch {
            /* 已断开 */
        }
        try {
            rt.bastion?.end();
        }
        catch {
            /* 已断开 */
        }
        rt.bastion = null;
        rt.proxy?.dispose();
        rt.proxy = null;
    }
    /* -------------------------------------------------------------- */
    /* SFTPWrapper 回调的 Promise 化与递归删除                          */
    /* -------------------------------------------------------------- */
    realpath(sftp, path) {
        return new Promise((resolve, reject) => {
            sftp.realpath(path, (error, absPath) => (error !== undefined ? reject(sftpFail('realpath 失败', path, error)) : resolve(absPath)));
        });
    }
    /** stat 的静默版：路径不存在等错误一律回 null（mkdir -p 的逐级探测用）。 */
    statQuiet(sftp, path) {
        return new Promise((resolve) => {
            sftp.stat(path, (error, stats) => (error !== undefined || stats === undefined ? resolve(null) : resolve(stats)));
        });
    }
    mkdirOne(sftp, path) {
        return new Promise((resolve, reject) => {
            sftp.mkdir(path, (error) => (error != null ? reject(sftpFail('创建目录失败', path, error)) : resolve()));
        });
    }
    readdir(sftp, path) {
        return new Promise((resolve, reject) => {
            sftp.readdir(path, (error, list) => (error !== undefined ? reject(sftpFail('读取目录失败', path, error)) : resolve(list)));
        });
    }
    async removeEntry(sftp, path, recursive) {
        const stats = await new Promise((resolve, reject) => {
            sftp.lstat(path, (error, stats) => (error !== undefined ? reject(sftpFail('删除失败', path, error)) : resolve(stats)));
        });
        if (!stats.isDirectory()) {
            await new Promise((resolve, reject) => {
                sftp.unlink(path, (error) => (error != null ? reject(sftpFail('删除失败', path, error)) : resolve()));
            });
            return;
        }
        if (!recursive) {
            await new Promise((resolve, reject) => {
                // 不预设原因：非空与权限拒绝在 SFTP 层都是笼统的 Failure，把两种可能
                // 一并列出让用户自行分辨（此前一律归因为「非空」误导权限问题）
                sftp.rmdir(path, (error) => (error != null ? reject(sftpFail('删除目录失败', path, error, '（目录非空时需 recursive:true；若非此原因，多为账号对该目录无写权限）')) : resolve()));
            });
            return;
        }
        const children = await this.readdir(sftp, path);
        const base = path.endsWith('/') ? path : path + '/';
        for (const child of children) {
            if (DOT_ENTRIES.has(child.filename))
                continue;
            await this.removeEntry(sftp, base + child.filename, true);
        }
        await new Promise((resolve, reject) => {
            sftp.rmdir(path, (error) => (error != null ? reject(sftpFail('删除目录失败', path, error)) : resolve()));
        });
    }
}
//# sourceMappingURL=sftp.js.map