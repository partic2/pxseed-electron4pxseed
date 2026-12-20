// Fetch and cache the electron4pxseed release (including the bundled 7z extractor).
import { requirejs } from 'partic2/jsutils1/base'
import { getWWWRoot } from 'partic2/jsutils1/webutils'
import { buildTjs } from 'partic2/tjshelper/tjsbuilder'
import { defaultFileSystem, ensureDefaultFileSystem, getSimpleFileSysteNormalizedPath, getSimpleFileSysteNormalizedWWWRoot } from 'partic2/CodeRunner/JsEnviron';

const __name__=requirejs.getLocalRequireModule(require)

let sep=getWWWRoot().includes('\\')?'\\':'/';

// Minimal platform-aware path helper (webutils.path always uses '/').
const path={
    sep,
    join(...args:string[]){
        let parts:string[]=[]
        let leadingSep=''
        for(let arg of args){
            if(arg==null||arg==='')continue
            let normalized=arg.replace(/[\\/]+/g,sep)
            if(parts.length===0&&normalized.startsWith(sep))leadingSep=sep
            for(let part of normalized.split(sep)){
                if(part===''||part==='.')continue
                if(part==='..'){
                    if(parts.length>0&&parts[parts.length-1]!=='..'){
                        parts.pop()
                    }else if(leadingSep===''){
                        parts.push(part)
                    }
                }else{
                    parts.push(part)
                }
            }
        }
        return leadingSep+parts.join(sep)
    },
    dirname(p:string){
        let normalized=p.replace(/[\\/]+/g,sep)
        let idx=normalized.lastIndexOf(sep)
        if(idx<0)return '.'
        if(idx===0)return sep
        return normalized.substring(0,idx)
    }
}

export const ELECTRON4PXSEED_SOURCE={
    version:'1.0',
    downloadBase:'https://cnb.cool/partic2/electron4pxseed/-/releases/download',
}

export type ElectronPlatform='linux'|'windows'
export type ElectronArch='x64'|'arm64'|'ia32'

interface ReleaseAsset{
    name:string,
    size?:number
}

// Per-platform release archives for version 1.0
const DIST_ASSETS:Record<string,ReleaseAsset>={
    'linux-x64':{name:'electron4pxseed-linux-x64.7z',size:75004894},
    'linux-arm64':{name:'electron4pxseed-linux-arm64.7z',size:73004866},
    'windows-x64':{name:'electron4pxseed-win32-x64.7z',size:73030310},
    'windows-ia32':{name:'electron4pxseed-win32-ia32.7z',size:69169033}
}

// 7z extractor published alongside the release archives
const SEVEN_ZIP_ASSETS:Record<string,ReleaseAsset>={
    'linux-x64':{name:'7z-linux-x64'},
    'linux-arm64':{name:'7z-linux-arm64'},
    'windows-x64':{name:'7z-windows-x64.exe'},
    'windows-ia32':{name:'7z-windows-ia32.exe'}
}

export interface Electron4PxseedProgress{
    phase:'download tool'|'download'|'verify'|'extract',
    asset:string,
    downloadedBytes:number,
    totalBytes:number
}

export interface Electron4PxseedInstall{
    version:string,
    platform:ElectronPlatform,
    arch:ElectronArch,
    /** Extracted release root directory (contains the executable and resources) */
    dir:string,
    /** Absolute path of the electron4pxseed executable */
    executable:string,
    /** Cached path of the downloaded release archive */
    archive:string,
    /** Whether this result came directly from the cache */
    cached:boolean
}

export interface FetchElectron4PxseedOptions{
    version?:string,
    /** Inferred from the current runtime platform when omitted */
    platform?:ElectronPlatform,
    /** Inferred from the current runtime architecture when omitted */
    arch?:ElectronArch,
    /** Defaults to <wwwroot>/partic2/electron4pxseed/data/electron/<version> */
    cacheDir?:string,
    onProgress?:(progress:Electron4PxseedProgress)=>void,
    /** Ignore existing cache and download/extract again */
    force?:boolean,
    /** Override the release download base URL, defaults to ELECTRON4PXSEED_SOURCE.downloadBase */
    downloadBase?:string
}

interface InstallManifest{
    version:string,
    target:string,
    asset:string,
    executable:string,
    installedAt:string
}

export function getElectron4PxseedCacheDir(version=ELECTRON4PXSEED_SOURCE.version){
    return path.join(getWWWRoot(),'partic2','electron4pxseed','data','electron',version)
}

function detectTarget(t:typeof tjs,opt:FetchElectron4PxseedOptions){
    let rawPlatform=(t as any).system?.platform??(globalThis as any).process?.platform??''
    // Remote tjs(RPC) does not provide arch; fall back to process info, defaulting to x64
    let rawArch=(t as any).system?.arch??(globalThis as any).process?.arch??'x64'
    let platform:ElectronPlatform
    switch(rawPlatform){
        case 'linux': platform='linux'; break
        case 'windows': case 'win32': platform='windows'; break
        case 'darwin': throw new Error('electron4pxseed does not provide a darwin release')
        default: throw new Error('Unsupported platform for electron4pxseed: '+rawPlatform)
    }
    let arch:ElectronArch
    switch(String(rawArch).toLowerCase()){
        case 'x64': case 'x86_64': case 'amd64': arch='x64'; break
        case 'arm64': case 'aarch64': arch='arm64'; break
        case 'ia32': case 'x86': case 'i386': case 'i686': arch='ia32'; break
        default: throw new Error('Unsupported architecture for electron4pxseed: '+rawArch)
    }
    return {
        platform:opt.platform??platform,
        arch:opt.arch??arch
    }
}

function assetKey(platform:ElectronPlatform,arch:ElectronArch){
    return platform+'-'+arch
}

function getAsset(key:string,assets:Record<string,ReleaseAsset>,kind:string){
    let asset=assets[key]
    if(asset==null){
        throw new Error('No '+kind+' for '+key+', supported: '+Object.keys(assets).join(', '))
    }
    return asset
}

function report(cb:FetchElectron4PxseedOptions['onProgress'],progress:Electron4PxseedProgress){
    if(cb==null)return
    try{cb(progress)}catch(err){}
}

async function statOrNull(t:typeof tjs,p:string){
    try{
        return await t.stat(p)
    }catch(err){
        return null
    }
}

async function removeIfExists(t:typeof tjs,p:string){
    try{
        await t.remove(p)
    }catch(err){}
}

async function syncPermissions(t:typeof tjs,src:string,dest:string){
    if(typeof (t as any).chmod!=='function')return;
    let srcStat=await statOrNull(t,src);
    if(srcStat==null)return;
    let destStat=await statOrNull(t,dest);
    if(destStat==null)return;
    if(srcStat.isDirectory && destStat.isDirectory){
        let readDir:((p:string)=>Promise<tjs.DirHandle>)=(t as any).readDir??(t as any).readdir;
        let dirHandle=await readDir.call(t,src);
        try{
            for await(let ent of dirHandle){
                await syncPermissions(t,path.join(src,ent.name),path.join(dest,ent.name));
            }
        }finally{
            await dirHandle.close().catch(()=>{});
        }
    }
    let mode=Number((srcStat as any).mode);
    if(Number.isFinite(mode) && mode>0){
        try{
            await (t as any).chmod(dest,mode&0o7777);
        }catch(err){}
    }
}

async function ensureDir(t:typeof tjs,dirPath:string){
    // Different runtimes expose makeDir / mkdir
    let makeDir:((p:string)=>Promise<void>)=(t as any).makeDir??(t as any).mkdir
    let normalized=dirPath.replace(/[\\/]+/g,sep)
    let parts=normalized.split(sep)
    let cur=parts[0]===''?sep:''
    for(let i=0;i<parts.length;i++){
        let part=parts[i]
        if(part===''||part==='.')continue
        if(i===0&&cur===''){
            cur=part
            if(/^[a-zA-Z]:$/.test(cur))continue
        }else{
            cur=cur===''||cur.endsWith(sep)?cur+part:cur+sep+part
        }
        try{
            await makeDir.call(t,cur)
        }catch(err){}
    }
    let st=await statOrNull(t,dirPath)
    if(st==null||!st.isDirectory){
        throw new Error('Failed to create directory: '+dirPath)
    }
}

async function readStreamText(reader:tjs.Reader|null|undefined){
    if(reader==null)return ''
    let chunks:Uint8Array[]=[]
    let total=0
    let buf=new Uint8Array(64*1024)
    while(true){
        let n=await reader.read(buf)
        if(n==null||n<=0)break
        let chunk=buf.slice(0,n)
        chunks.push(chunk)
        total+=chunk.length
        if(total>=1024*1024)break
    }
    let all=new Uint8Array(total)
    let offset=0
    for(let chunk of chunks){
        all.set(chunk,offset)
        offset+=chunk.length
    }
    return new TextDecoder().decode(all)
}

async function runProcess(t:typeof tjs,args:string[],cwd?:string){
    let proc=await t.spawn(args,{stdout:'pipe',stderr:'pipe',cwd})
    let stdout=readStreamText(proc.stdout)
    let stderr=readStreamText(proc.stderr)
    let status=await proc.wait()
    return {status,stdout:await stdout,stderr:await stderr}
}

async function downloadAsset(t:typeof tjs,url:string,asset:ReleaseAsset,destPath:string,
        opt:{mode?:number,force?:boolean,onProgress?:FetchElectron4PxseedOptions['onProgress'],phase:Electron4PxseedProgress['phase']}){
    if(!opt.force){
        let st=await statOrNull(t,destPath)
        if(st!=null&&st.isFile&&st.size===asset.size)return
    }
    await ensureDir(t,path.dirname(destPath))
    let partPath=destPath+'.part'
    await removeIfExists(t,partPath)
    let resp=await fetch(url)
    if(!resp.ok){
        throw new Error('Failed to download '+url+': HTTP '+resp.status+' '+resp.statusText)
    }
    let totalBytes=Number(resp.headers.get('content-length'))||asset.size
    let received=0
    let lastReport=0
    let fh=await t.open(partPath,'w',opt.mode)
    try{
        let reader=resp.body?.getReader()
        if(reader!=null){
            while(true){
                let {done,value}=await reader.read()
                if(done)break
                if(value==null||value.length===0)continue
                await fh.write(value,received)
                received+=value.length
                let now=Date.now()
                if(opt.onProgress!=null&&totalBytes!=undefined && (now-lastReport>=200||received>=totalBytes)){
                    lastReport=now
                    report(opt.onProgress,{phase:opt.phase,asset:asset.name,downloadedBytes:received,totalBytes})
                }
            }
        }else{
            let data=new Uint8Array(await resp.arrayBuffer())
            await fh.write(data,0)
            received=data.length
        }
    }catch(err){
        await fh.close().catch(()=>{})
        await removeIfExists(t,partPath)
        throw err
    }
    await fh.close()
    report(opt.onProgress,{phase:opt.phase,asset:asset.name,downloadedBytes:received,totalBytes:asset.size??1})
    await removeIfExists(t,destPath)
    await t.rename(partPath,destPath)
}

async function findExecutable(t:typeof tjs,installDir:string,platform:ElectronPlatform){
    let names=platform==='windows'
        ?['electron4pxseed.exe','electron.exe']
        :['electron4pxseed','electron']
    let queue=[{dir:installDir,depth:0}]
    while(queue.length>0){
        let cur=queue.shift()!
        for(let name of names){
            let p=path.join(cur.dir,name)
            let st=await statOrNull(t,p)
            if(st!=null&&st.isFile)return p
        }
        if(cur.depth>=4)continue
        let readDir:((p:string)=>Promise<tjs.DirHandle>)=(t as any).readDir??(t as any).readdir
        let dirHandle=await readDir.call(t,cur.dir)
        try{
            for await(let ent of dirHandle){
                if(ent.isDirectory&&ent.name!=='locales'&&ent.name!=='resources'){
                    queue.push({dir:path.join(cur.dir,ent.name),depth:cur.depth+1})
                }
            }
        }finally{
            await dirHandle.close().catch(()=>{})
        }
    }
    throw new Error('electron4pxseed executable not found under '+installDir)
}

async function readManifest(t:typeof tjs,installDir:string){
    let manifestPath=path.join(installDir,'.install.json')
    let st=await statOrNull(t,manifestPath)
    if(st==null||!st.isFile)return null
    try{
        let data=await t.readFile(manifestPath)
        return JSON.parse(new TextDecoder().decode(data)) as InstallManifest
    }catch(err){
        return null
    }
}

async function writeManifest(t:typeof tjs,installDir:string,manifest:InstallManifest){
    let fh=await t.open(path.join(installDir,'.install.json'),'w')
    try{
        await fh.write(new TextEncoder().encode(JSON.stringify(manifest,null,2)))
    }finally{
        await fh.close()
    }
}

export async function getCachedElectron4Pxseed(opt?:FetchElectron4PxseedOptions):Promise<Electron4PxseedInstall|null>{
    let t=await buildTjs()
    let version=opt?.version??ELECTRON4PXSEED_SOURCE.version
    let {platform,arch}=detectTarget(t,opt??{})
    let key=assetKey(platform,arch)
    let asset=getAsset(key,DIST_ASSETS,'electron4pxseed release')
    let cacheDir=opt?.cacheDir??getElectron4PxseedCacheDir(version)
    let installDir=path.join(cacheDir,key)
    let manifest=await readManifest(t,installDir)
    if(manifest==null||manifest.version!==version||manifest.target!==key||manifest.asset!==asset.name){
        return null
    }
    let executable=path.join(installDir,manifest.executable)
    let st=await statOrNull(t,executable)
    if(st==null||!st.isFile)return null
    return {
        version,platform,arch,
        dir:installDir,
        executable,
        archive:path.join(cacheDir,asset.name),
        cached:true
    }
}

/**
 * Locate the electron4pxseed executable inside an already extracted directory
 * (used for the copy bundled with the release).
 * Returns null when the directory does not exist or no executable is found.
 */
export async function getElectron4PxseedInDir(dir:string,opt?:{
    platform?:ElectronPlatform,
    arch?:ElectronArch,
    version?:string
}):Promise<Electron4PxseedInstall|null>{
    let t=await buildTjs()
    let {platform,arch}=detectTarget(t,opt??{})
    let st=await statOrNull(t,dir)
    if(st==null||!st.isDirectory)return null
    let executable:string
    try{
        executable=await findExecutable(t,dir,platform)
    }catch(err){
        return null
    }
    return {
        version:opt?.version??ELECTRON4PXSEED_SOURCE.version,
        platform,arch,
        dir,
        executable,
        archive:'',
        cached:true
    }
}

const pendingFetches=new Map<string,Promise<Electron4PxseedInstall>>()

/**
 * Ensure the electron4pxseed for the current platform is downloaded and extracted
 * into the local cache, returning the executable path.
 * Returns the cache hit when already installed; force=true downloads and extracts again.
 */
export async function fetchElectron4Pxseed(opt?:FetchElectron4PxseedOptions):Promise<Electron4PxseedInstall>{
    let t=await buildTjs()
    let version=opt?.version??ELECTRON4PXSEED_SOURCE.version
    let {platform,arch}=detectTarget(t,opt??{})
    let key=assetKey(platform,arch)
    if(opt?.force!==true){
        let cached=await getCachedElectron4Pxseed({...opt,version,platform,arch})
        if(cached!=null)return cached
    }
    let pendingKey=version+'/'+key
    let pending=pendingFetches.get(pendingKey)
    if(pending!=null)return await pending
    let task=doFetch(t,version,platform,arch,opt)
    pendingFetches.set(pendingKey,task)
    try{
        return await task
    }finally{
        pendingFetches.delete(pendingKey)
    }
}


//bundle electron4pxseed to www root
//NOTE: Will skiped if the target file is existed(electron runtime files).
export async function bundleElectron4PxseedToWwwRoot(newWWWRoot:string,
        selectedVersion:Array<{platform:ElectronPlatform,arch:ElectronArch}>){
    newWWWRoot=getSimpleFileSysteNormalizedPath(newWWWRoot);
    await ensureDefaultFileSystem();
    let tjseasyapi=await import('partic2/JsNotebook/tjseasyapi');
    await tjseasyapi.files.init();
    let {path}=await import('partic2/jsutils1/webutils');
    let version=ELECTRON4PXSEED_SOURCE.version;
    let srcWWWRoot=getSimpleFileSysteNormalizedWWWRoot();
    let srcPkgDir=path.join(srcWWWRoot,__name__,'..');
    let destPkgDir=path.join(newWWWRoot,__name__,'..');
    let srcDataDir=path.join(srcPkgDir,'data');
    let t=await buildTjs();
    let hasPosixTarget=selectedVersion.some((item)=>item.platform!=='windows');
    // Copy package files except data; electron runtime files are copied selectively below.
    await tjseasyapi.files.copyFileTree(srcPkgDir,destPkgDir,{
        ignore:(name:string,fullPath:string)=>{
            let lower=name.toLowerCase();
            return fullPath===srcDataDir||lower.endsWith('.7z')||lower.endsWith('.part');
        },
        confilctPolicy:'overwrite'
    });
    if(hasPosixTarget){
        await syncPermissions(t,srcPkgDir,destPkgDir);
    }
    let srcConfigPath=path.join(srcDataDir,'config.json');
    if(await defaultFileSystem!.filetype(srcConfigPath)==='file'){
        let destConfigPath=path.join(destPkgDir,'data','config.json');
        await defaultFileSystem!.mkdir(path.dirname(destConfigPath));
        await tjseasyapi.files.copyFileTree(srcConfigPath,destConfigPath,{confilctPolicy:'overwrite'});
        if(hasPosixTarget){
            await syncPermissions(t,srcConfigPath,destConfigPath);
        }
    }
    let srcCacheDir=path.join(srcDataDir,'electron',version);
    let destCacheDir=path.join(destPkgDir,'data','electron',version);
    let setExecutable=async(p:string)=>{
        if(typeof (t as any).chmod!=='function')return;
        try{
            await (t as any).chmod(p,0o755);
        }catch(err){}
    };
    for(let item of selectedVersion){
        let {platform,arch}=item;
        let key=assetKey(platform,arch);
        let install=await getCachedElectron4Pxseed({version,platform,arch});
        if(install==null){
            install=await fetchElectron4Pxseed({version,platform,arch});
        }
        let destInstallDir=path.join(destCacheDir,key);
        await tjseasyapi.files.copyFileTree(install.dir,destInstallDir,{confilctPolicy:'skip'});
        if(platform!=='windows'){
            await syncPermissions(t,install.dir,destInstallDir);
            let relativeExecutable=install.executable.substring(install.dir.length).replace(/^[\\/]+/,'');
            await setExecutable(path.join(destInstallDir,relativeExecutable));
        }
        let toolAsset=getAsset(key,SEVEN_ZIP_ASSETS,'7z tool');
        let srcToolPath=path.join(srcCacheDir,'tools',toolAsset.name);
        let destToolPath=path.join(destCacheDir,'tools',toolAsset.name);
        await defaultFileSystem!.mkdir(path.dirname(destToolPath));
        await tjseasyapi.files.copyFileTree(srcToolPath,destToolPath,{confilctPolicy:'skip'});
        if(platform!=='windows'){
            await syncPermissions(t,srcToolPath,destToolPath);
            await setExecutable(destToolPath);
        }
    }
}

async function doFetch(t:typeof tjs,version:string,platform:ElectronPlatform,arch:ElectronArch,
        opt?:FetchElectron4PxseedOptions):Promise<Electron4PxseedInstall>{
    let key=assetKey(platform,arch)
    let asset=getAsset(key,DIST_ASSETS,'electron4pxseed release')
    let toolAsset=getAsset(key,SEVEN_ZIP_ASSETS,'7z tool')
    let cacheDir=opt?.cacheDir??getElectron4PxseedCacheDir(version)
    let installDir=path.join(cacheDir,key)
    let archivePath=path.join(cacheDir,asset.name)
    let toolPath=path.join(cacheDir,'tools',toolAsset.name)
    let downloadBase=opt?.downloadBase
    if(downloadBase==null||downloadBase===''){
        let envBase=(t as any).env?.PXSEED_ELECTRON4PXSEED_DOWNLOAD_BASE
        if(typeof envBase==='string' && envBase!=='')downloadBase=envBase
    }
    if(downloadBase==null||downloadBase===''){
        downloadBase=ELECTRON4PXSEED_SOURCE.downloadBase
    }
    let baseUrl=downloadBase.replace(/\/+$/,'')+'/'+version+'/'

    await downloadAsset(t,baseUrl+toolAsset.name,toolAsset,toolPath,{
        mode:platform==='windows'?undefined:0o755,
        force:opt?.force,
        onProgress:opt?.onProgress,
        phase:'download tool'
    })
    if(platform!=='windows'&&typeof t.chmod==='function'){
        await t.chmod(toolPath,0o755)
    }

    await downloadAsset(t,baseUrl+asset.name,asset,archivePath,{
        force:opt?.force,
        onProgress:opt?.onProgress,
        phase:'download'
    })

    let test=await runProcess(t,[toolPath,'t',archivePath,'-y','-bd','-bso0','-bsp0'])
    if(test.status.exit_status!==0){
        await removeIfExists(t,archivePath)
        throw new Error('7z integrity check failed for '+asset.name+': '+
            (test.stderr||test.stdout||('exit '+test.status.exit_status)))
    }

    await removeIfExists(t,installDir)
    await ensureDir(t,installDir)
    let extract=await runProcess(t,[toolPath,'x',archivePath,'-o'+installDir,'-y','-bd','-bso0','-bsp0'])
    if(extract.status.exit_status!==0){
        throw new Error('Failed to extract '+asset.name+': '+
            (extract.stderr||extract.stdout||('exit '+extract.status.exit_status)))
    }

    let executable=await findExecutable(t,installDir,platform)
    let relativeExecutable=executable.substring(installDir.length+1)
    await writeManifest(t,installDir,{
        version,target:key,asset:asset.name,executable:relativeExecutable,
        installedAt:new Date().toISOString()
    })
    return {
        version,platform,arch,
        dir:installDir,
        executable,
        archive:archivePath,
        cached:false
    }
}
