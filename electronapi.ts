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

function markWindow(win:Electron.BrowserWindow|null,autoClose=false){
    if(win!=null){
        (win as any)[RpcSerializeMagicMark]={autoClose};
    }
    return win;
}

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
    return electron.BrowserWindow.getAllWindows().map((win)=>markWindow(win,false));
}

export async function getFocusedWindow(){
    return markWindow(electron.BrowserWindow.getFocusedWindow(),false);
}

export async function getWindowById(id:number){
    return markWindow(electron.BrowserWindow.fromId(id),false);
}

export async function closeWindow(win:Electron.BrowserWindow){
    if(win!=null&&!win.isDestroyed()){
        win.close();
    }
}

export async function destroyWindow(win:Electron.BrowserWindow){
    if(win!=null&&!win.isDestroyed()){
        win.destroy();
    }
}

export async function openDevTools(win:Electron.BrowserWindow,options?:Electron.OpenDevToolsOptions){
    win.webContents.openDevTools(options);
}

export async function capturePage(win:Electron.BrowserWindow,rect?:Electron.Rectangle){
    let image=await win.webContents.capturePage(rect);
    let size=image.getSize();
    return {
        width:size.width,
        height:size.height,
        png:new Uint8Array(image.toPNG())
    };
}

export async function showOpenDialog(options?:Electron.OpenDialogOptions,win?:Electron.BrowserWindow){
    options=options??{};
    let result=win?await electron.dialog.showOpenDialog(win,options):await electron.dialog.showOpenDialog(options);
    return {
        canceled:result.canceled,
        filePaths:result.filePaths
    };
}

export async function showSaveDialog(options?:Electron.SaveDialogOptions,win?:Electron.BrowserWindow){
    options=options??{};
    let result=win?await electron.dialog.showSaveDialog(win,options):await electron.dialog.showSaveDialog(options);
    return {
        canceled:result.canceled,
        filePath:result.filePath
    };
}

export async function showMessageBox(options:Electron.MessageBoxOptions,win?:Electron.BrowserWindow){
    let result=win?await electron.dialog.showMessageBox(win,options):await electron.dialog.showMessageBox(options);
    return {
        response:result.response,
        checkboxChecked:result.checkboxChecked
    };
}

export async function showErrorBox(title:string,content:string){
    electron.dialog.showErrorBox(title,content);
}

export async function openExternal(url:string,options?:Electron.OpenExternalOptions){
    await electron.shell.openExternal(url,options);
}

export async function openPath(path:string){
    return await electron.shell.openPath(path);
}

export async function showItemInFolder(path:string){
    electron.shell.showItemInFolder(path);
}

export async function beep(){
    electron.shell.beep();
}

export async function clipboardReadText(type?:'selection'|'clipboard'){
    return electron.clipboard.readText(type);
}

export async function clipboardWriteText(text:string,type?:'selection'|'clipboard'){
    electron.clipboard.writeText(text,type);
}

export async function clipboardReadHTML(type?:'selection'|'clipboard'){
    return electron.clipboard.readHTML(type);
}

export async function clipboardWriteHTML(html:string,type?:'selection'|'clipboard'){
    electron.clipboard.writeHTML(html,type);
}

export async function clipboardReadImage(){
    let image=electron.clipboard.readImage();
    if(image.isEmpty()){
        return {isEmpty:true,width:0,height:0,png:new Uint8Array(0)};
    }
    let size=image.getSize();
    return {
        isEmpty:false,
        width:size.width,
        height:size.height,
        png:new Uint8Array(image.toPNG())
    };
}

export async function clipboardWriteImage(png:Uint8Array){
    if(!(png instanceof Uint8Array)){
        throw new Error('png must be Uint8Array');
    }
    let buffer=Buffer.from(png.buffer,png.byteOffset,png.byteLength);
    let image=electron.nativeImage.createFromBuffer(buffer);
    if(image.isEmpty()){
        throw new Error('Invalid PNG image data');
    }
    electron.clipboard.writeImage(image);
    let size=image.getSize();
    return {width:size.width,height:size.height};
}

export async function clipboardClear(type?:'selection'|'clipboard'){
    electron.clipboard.clear(type);
}

export async function getAppInfo(){
    return {
        name:electron.app.getName(),
        version:electron.app.getVersion(),
        appPath:electron.app.getAppPath(),
        locale:electron.app.getLocale(),
        systemLocale:electron.app.getSystemLocale(),
        isPackaged:electron.app.isPackaged,
        platform:process.platform,
        arch:process.arch,
        electronVersion:process.versions.electron,
        chromeVersion:process.versions.chrome,
        nodeVersion:process.versions.node
    };
}

export async function getAppPath(name:Parameters<typeof electron.app.getPath>[0]){
    return electron.app.getPath(name);
}

export async function quitApp(){
    electron.app.quit();
}

export async function relaunchApp(options?:Electron.RelaunchOptions){
    electron.app.relaunch(options);
}

export async function getPrimaryDisplay(){
    return electron.screen.getPrimaryDisplay();
}

export async function getAllDisplays(){
    return electron.screen.getAllDisplays();
}

export async function getCursorScreenPoint(){
    return electron.screen.getCursorScreenPoint();
}

export async function getSystemInfo(){
    return {
        platform:process.platform,
        arch:process.arch,
        locale:electron.app.getLocale(),
        darkMode:electron.nativeTheme.shouldUseDarkColors,
        displays:electron.screen.getAllDisplays().map((display)=>({
            id:display.id,
            label:display.label,
            bounds:display.bounds,
            workArea:display.workArea,
            size:display.size,
            scaleFactor:display.scaleFactor,
            rotation:display.rotation,
            internal:display.internal
        }))
    };
}

let activeNotifications=new Set<Electron.Notification>();

export async function showNotification(options:Electron.NotificationConstructorOptions){
    let notification=new electron.Notification(options);
    activeNotifications.add(notification);
    notification.once('close',()=>activeNotifications.delete(notification));
    notification.once('failed',()=>activeNotifications.delete(notification));
    notification.show();
}
