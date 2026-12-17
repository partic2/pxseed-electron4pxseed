import { BrowserWindow } from 'electron';
import { RpcSerializeMagicMark } from 'partic2/pxprpcClient/pxseedremotefuncs';



export let electron=(globalThis as any).__electron as typeof import('electron');

electron.Menu.setApplicationMenu(null);

electron.app.on('window-all-closed', () => {});

export async function whenReady(){
    return electron.app.whenReady();
}

export let ignorePreventUnload=true;

export async function setIgnorePreventUnload(ignore:boolean){
    ignorePreventUnload=ignore;
}


export async function waitEvent<ET>(eventSource:{once:(type:ET,cb:Function)=>void},eventFilter:ET){
    return new Promise((resolve)=>{
        eventSource.once(eventFilter,resolve)
    })
};

export async function createBrowserWindow(options?:Electron.BrowserWindowConstructorOptions){
    let win=new electron.BrowserWindow(options);
    (win as any)[RpcSerializeMagicMark]={autoClose:true}
    // Ignore page beforeunload handlers so the native window can be closed normally.
    win.webContents.on('will-prevent-unload',(event:any)=>{
        if(ignorePreventUnload){
            event.preventDefault();
        }
    });
    return win;
}

export async function getAllWindows(){
    return BrowserWindow.getAllWindows();
}


