import { Singleton } from 'partic2/CodeRunner/jsutils2';
import { getWWWRoot } from 'partic2/jsutils1/webutils';
import { buildTjs } from 'partic2/tjshelper/tjsbuilder';
import { PxprpcIoFromTjsStream } from 'partic2/tjshelper/tjsutil';
import { Client } from 'pxprpc/base';
import { RpcExtendClient1 } from 'pxprpc/extend';
import { easyCallRemoteJsonFunction } from 'partic2/pxprpcClient/pxseedremotefuncs';
import { sleep } from 'partic2/jsutils1/base';
import { getElectron4PxseedCacheDir } from './electron-fetch';

function joinPath(base:string,...parts:string[]){
    let sep=base.includes('\\')?'\\':'/';
    let result=base;
    for(let part of parts){
        if(result.endsWith('/')||result.endsWith('\\')){
            result+=part;
        }else{
            result+=sep+part;
        }
    }
    return result;
}

export function getElectron4PxseedPackageDir(){
    return joinPath(getWWWRoot(),'partic2','electron4pxseed');
}

async function statOrNull(tjs:Awaited<ReturnType<typeof buildTjs>>,p:string){
    try{
        return await tjs.stat(p);
    }catch(err){
        return null;
    }
}

export async function findElectron4PxseedExecutable(version?:string){
    let tjs=await buildTjs();
    let cacheDir=version?getElectron4PxseedCacheDir(version):joinPath(getElectron4PxseedPackageDir(),'data','electron');
    let isWindows=tjs.system.platform==='windows';
    let names=isWindows
        ?['electron4pxseed.exe','electron.exe']
        :['electron4pxseed','electron'];
    let queue=[{dir:cacheDir,depth:0}];
    while(queue.length>0){
        let cur=queue.shift()!;
        for(let name of names){
            let p=joinPath(cur.dir,name);
            let st=await statOrNull(tjs,p);
            if(st!=null&&st.isFile)return p;
        }
        if(cur.depth>=6)continue;
        let st=await statOrNull(tjs,cur.dir);
        if(st==null||!st.isDirectory)continue;
        let dirHandle=await tjs.readDir(cur.dir);
        try{
            for await(let entry of dirHandle){
                if(entry.isDirectory&&entry.name!=='locales'&&entry.name!=='resources'){
                    queue.push({dir:joinPath(cur.dir,entry.name),depth:cur.depth+1});
                }
            }
        }finally{
            await dirHandle.close().catch(()=>{});
        }
    }
    return null;
}

export async function getElectron4PxseedRpcConfig(){
    let tjs=await buildTjs();
    let config={listenOn:{host:'127.0.0.1',port:2130}};
    try{
        let data=await tjs.readFile(joinPath(getElectron4PxseedPackageDir(),'data','config.json'));
        let parsed=JSON.parse(new TextDecoder().decode(data));
        if(parsed?.listenOn?.host!=undefined){
            config.listenOn.host=String(parsed.listenOn.host);
        }
        if(parsed?.listenOn?.port!=undefined){
            config.listenOn.port=Number(parsed.listenOn.port);
        }
    }catch(err){}
    return config;
}

async function tryConnectElectron4PxseedRpc(host:string,port:number){
    let tjs=await buildTjs();
    let conn=await tjs.connect('tcp',host,port) as tjs.Connection;
    try{
        return await new RpcExtendClient1(new Client(new PxprpcIoFromTjsStream(conn as any,conn as any,conn))).init();
    }catch(err){
        try{(conn as any).close?.()}catch(e2){}
        throw err;
    }
}

export interface Electron4PxseedServiceOptions{
    version?:string,
    executable?:string
}

let serviceOptions:Electron4PxseedServiceOptions|undefined=undefined;

export let electron4PxseedRpc=new Singleton<RpcExtendClient1>(async ()=>{
    let tjs=await buildTjs();
    let rpcConfig=await getElectron4PxseedRpcConfig();
    let client:RpcExtendClient1|null=null;
    try{
        client=await tryConnectElectron4PxseedRpc(rpcConfig.listenOn.host,rpcConfig.listenOn.port);
    }catch(err){}
    if(client==null){
        let executable=serviceOptions?.executable??await findElectron4PxseedExecutable(serviceOptions?.version);
        if(executable==null){
            throw new Error('electron4pxseed executable not found under '+joinPath(getElectron4PxseedPackageDir(),'data','electron'));
        }
        let electronRunScript=joinPath(getElectron4PxseedPackageDir(),'electron-run.js');
        let executableDir=executable.replace(/[\\\/][^\\\/]*$/,'');
        console.warn('launching electron4pxseed service: '+executable+' '+electronRunScript);
        await tjs.spawn([executable,electronRunScript],{cwd:executableDir});
        for(let i=0;i<150;i++){
            await sleep(200);
            try{
                client=await tryConnectElectron4PxseedRpc(rpcConfig.listenOn.host,rpcConfig.listenOn.port);
                break;
            }catch(err){}
        }
    }
    if(client==null){
        throw new Error(`electron4pxseed rpc service not reachable at ${rpcConfig.listenOn.host}:${rpcConfig.listenOn.port}`);
    }
    console.warn('connected to electron4pxseed rpc service.');
    return client;
});

// Keep remote window proxies alive so local GC does not trigger remote object autoClose.
let retainedElectronWindows:any[]=[];

export async function createBrowserWindow(options?:Record<string,any>){
    let client=await electron4PxseedRpc.get();
    let win=await easyCallRemoteJsonFunction(client,'partic2/electron4pxseed/electronapi','createBrowserWindow',[options??{}]);
    retainedElectronWindows.push(win);
    return win;
}

export async function openElectron4PxseedWebview(entryUrl:string,opt?:Electron4PxseedServiceOptions){
    if(serviceOptions==null && !electron4PxseedRpc.done){
        serviceOptions=opt;
    }
    let win=await createBrowserWindow({width:1280,height:800});
    await win.loadURL(entryUrl);
    return win;
}
