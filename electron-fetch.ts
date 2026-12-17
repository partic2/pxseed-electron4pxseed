// 拉取并缓存 electron4pxseed 发行版（含自带的 7z 解压工具）。
import { getSimpleFileSysteNormalizedWWWRoot } from 'partic2/CodeRunner/JsEnviron'
import { requirejs } from 'partic2/jsutils1/base'
import { path } from 'partic2/jsutils1/webutils'
import { buildTjs } from 'partic2/tjshelper/tjsbuilder'

const __name__=requirejs.getLocalRequireModule(require)

export const ELECTRON4PXSEED_SOURCE={
    version:'1.0',
    downloadBase:'https://cnb.cool/partic2/electron4pxseed/-/releases/download',
}

export type ElectronPlatform='linux'|'windows'
export type ElectronArch='x64'|'arm64'|'ia32'

interface ReleaseAsset{
    name:string,
    size:number
}

// 1.0 版本各平台发行包
const DIST_ASSETS:Record<string,ReleaseAsset>={
    'linux-x64':{name:'electron4pxseed-linux-x64.7z',size:75004894},
    'linux-arm64':{name:'electron4pxseed-linux-arm64.7z',size:73004866},
    'windows-x64':{name:'electron4pxseed-win32-x64.7z',size:73030310},
    'windows-ia32':{name:'electron4pxseed-win32-ia32.7z',size:69169033}
}

// 与发行包同源的 7z 解压工具
const SEVEN_ZIP_ASSETS:Record<string,ReleaseAsset>={
    'linux-x64':{name:'7z-linux-x64',size:3759224},
    'linux-arm64':{name:'7z-linux-arm64',size:3105552},
    'windows-x64':{name:'7z-windows-x64.exe',size:1659704},
    'windows-ia32':{name:'7z-windows-ia32.exe',size:1359350}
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
    /** 解压后的发行包根目录（含可执行文件与 resources） */
    dir:string,
    /** electron4pxseed 可执行文件绝对路径 */
    executable:string,
    /** 下载的发行包缓存路径 */
    archive:string,
    /** 本次结果是否直接来自缓存 */
    cached:boolean
}

export interface FetchElectron4PxseedOptions{
    version?:string,
    /** 不指定时按当前运行时平台推断 */
    platform?:ElectronPlatform,
    /** 不指定时按当前运行时架构推断 */
    arch?:ElectronArch,
    /** 默认 <wwwroot>/partic2/electron4pxseed/data/electron/<version> */
    cacheDir?:string,
    onProgress?:(progress:Electron4PxseedProgress)=>void,
    /** 忽略已有缓存，重新下载并解压 */
    force?:boolean
}

interface InstallManifest{
    version:string,
    target:string,
    asset:string,
    executable:string,
    installedAt:string
}

export function getElectron4PxseedCacheDir(version=ELECTRON4PXSEED_SOURCE.version){
    return path.join(getSimpleFileSysteNormalizedWWWRoot(),__name__,'..','data','electron',version)
}

function detectTarget(t:typeof tjs,opt:FetchElectron4PxseedOptions){
    let rawPlatform=(t as any).system?.platform??(globalThis as any).process?.platform??''
    // 远程 tjs(RPC) 不提供 arch，退回进程信息，最终默认 x64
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

async function ensureDir(t:typeof tjs,dirPath:string){
    // 不同运行时分别暴露 makeDir / mkdir
    let makeDir:((p:string)=>Promise<void>)=(t as any).makeDir??(t as any).mkdir
    let cur=dirPath.startsWith('/')?'/':''
    for(let part of dirPath.split('/')){
        if(part===''||part==='.')continue
        cur=cur===''||cur.endsWith('/')?cur+part:cur+'/'+part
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
                if(opt.onProgress!=null&&(now-lastReport>=200||received>=totalBytes)){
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
    if(received!==asset.size){
        await removeIfExists(t,partPath)
        throw new Error('Downloaded size mismatch for '+asset.name+': expected '+asset.size+', got '+received)
    }
    report(opt.onProgress,{phase:opt.phase,asset:asset.name,downloadedBytes:received,totalBytes:asset.size})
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

const pendingFetches=new Map<string,Promise<Electron4PxseedInstall>>()

/**
 * 确保当前平台的 electron4pxseed 已下载并解压到本地缓存，返回可执行文件路径。
 * 已安装时直接命中缓存；force 为 true 时重新下载解压。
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

async function doFetch(t:typeof tjs,version:string,platform:ElectronPlatform,arch:ElectronArch,
        opt?:FetchElectron4PxseedOptions):Promise<Electron4PxseedInstall>{
    let key=assetKey(platform,arch)
    let asset=getAsset(key,DIST_ASSETS,'electron4pxseed release')
    let toolAsset=getAsset(key,SEVEN_ZIP_ASSETS,'7z tool')
    let cacheDir=opt?.cacheDir??getElectron4PxseedCacheDir(version)
    let installDir=path.join(cacheDir,key)
    let archivePath=path.join(cacheDir,asset.name)
    let toolPath=path.join(cacheDir,'tools',toolAsset.name)
    let baseUrl=ELECTRON4PXSEED_SOURCE.downloadBase+'/'+version+'/'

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

    report(opt?.onProgress,{phase:'verify',asset:asset.name,downloadedBytes:asset.size,totalBytes:asset.size})
    let test=await runProcess(t,[toolPath,'t',archivePath,'-y','-bd','-bso0','-bsp0'])
    if(test.status.exit_status!==0){
        await removeIfExists(t,archivePath)
        throw new Error('7z integrity check failed for '+asset.name+': '+
            (test.stderr||test.stdout||('exit '+test.status.exit_status)))
    }

    report(opt?.onProgress,{phase:'extract',asset:asset.name,downloadedBytes:asset.size,totalBytes:asset.size})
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
