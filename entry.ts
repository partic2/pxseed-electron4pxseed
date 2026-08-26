

declare var __electron:typeof import('electron')

import { defaultFileSystem, ensureDefaultFileSystem, getSimpleFileSysteNormalizedWWWRoot } from 'partic2/CodeRunner/JsEnviron'
import { buildTjs } from 'partic2/tjshelper/tjsbuilder';
import { utf8conv } from 'partic2/CodeRunner/jsutils2';
import { requirejs } from 'partic2/jsutils1/base';
import {path} from 'partic2/jsutils1/webutils'
import { RpcExtendServer1 } from 'pxprpc/extend';
import { Server } from 'pxprpc/base';
import { PxprpcIoFromTjsStream } from 'partic2/tjshelper/tjsutil';
import {__inited__ as nodeenvinited} from 'partic2/nodehelper/env';
import 'partic2/pxprpcClient/pxseedremotefuncs'

let __name__=requirejs.getLocalRequireModule(require);


async function main(){
  await nodeenvinited;
  await ensureDefaultFileSystem();
  let dataDir=getSimpleFileSysteNormalizedWWWRoot()+'/'+path.join(__name__,'..')+'/data'
  let configFile=path.join(dataDir,'config.json');
  let config={
    listenOn:{port:2130,host:'127.0.0.1'}
  }
  try{
    let bindata=await defaultFileSystem!.readAll(configFile);
    if(bindata!=null){
      let config1=JSON.parse(utf8conv(bindata));
      if(config1.listenOn!=undefined){
        Object.assign(config.listenOn,config1.listenOn)
      }
    }
  }catch(err){}
  let tjs=await buildTjs();
  let pxprpcTcpServer=await tjs.listen('tcp',config.listenOn.host,config.listenOn.port) as tjs.Listener;
  (async ()=>{
      try{
          while(true){
              let t1=await pxprpcTcpServer.accept();
              new RpcExtendServer1(new Server(new PxprpcIoFromTjsStream(t1,t1,t1))).serve();
          }                
      }catch(err:any){}
  })();

  

}

main();