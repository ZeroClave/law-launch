'use strict';
const { app, BrowserWindow, Menu, ipcMain, session, dialog } = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createDetector} = require('./detector.js');
const {createRequests} = require('./requests.cjs');
const {limits} = require('./engine.js');
const endpoint = 'https://zeroclave.com/v1/pii/detect';
const requests = createRequests(createDetector(endpoint), limits.source);
const index = path.join(__dirname,'index.html');
const documentURL = pathToFileURL(index).href;
const isMac = process.platform === 'darwin';
let mainWindow;

function fromApp(event) {
  const frame = event.senderFrame;
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents === event.sender &&
    frame && frame === event.sender.mainFrame && frame.url === documentURL);
}
ipcMain.handle('zc:detect',(event,id,text) =>
  fromApp(event) ? requests.submit(id,text) : {ok:false, code:'invalid'});
ipcMain.on('zc:cancel',(event,id) => {
  if (fromApp(event) && typeof id === 'string') requests.cancel(id);
});

function installMenu() {
  const edit = { label:'编辑', submenu:[
    {role:'undo',label:'撤销'}, {role:'redo',label:'重做'}, {type:'separator'},
    {role:'cut',label:'剪切'}, {role:'copy',label:'复制'}, {role:'paste',label:'粘贴'},
    {role:'selectAll',label:'全选'}
  ] };
  const view = {label:'显示',submenu:[
    {role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},
    {type:'separator'},{role:'togglefullscreen',label:'切换全屏'}
  ]};
  const windowMenu = {label:'窗口',submenu:[
    {role:'minimize',label:'最小化'},{role:'close',label:'关闭窗口'}
  ]};
  const template = [edit,view,windowMenu];
  if (isMac) template.unshift({label:'ZeroClave',submenu:[
    {role:'about',label:'关于 ZeroClave'},{type:'separator'},{role:'hide',label:'隐藏 ZeroClave'},
    {role:'quit',label:'退出 ZeroClave'}
  ]});
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openWindow() {
  const ses = session.fromPartition('zc-memory',{cache:false});
  ses.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
  ses.on('will-download', event => event.preventDefault());
  // All server calls are made by the detector in this process, never by a renderer.
  ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']}, (_details, callback) => callback({cancel:true}));
  const win = new BrowserWindow({
    title:'ZeroClave · 文本脱敏与还原', width:1260, height:856, minWidth:860, minHeight:650,
    backgroundColor:'#f5f7fb', show:false, autoHideMenuBar:!isMac,
    ...(isMac ? {titleBarStyle:'hiddenInset',trafficLightPosition:{x:19,y:30}} : {}),
    webPreferences:{
      session:ses, contextIsolation:true, sandbox:true, nodeIntegration:false, webSecurity:true,
      spellcheck:false, webviewTag:false, preload:path.join(__dirname,'preload.cjs')
    }
  });
  mainWindow = win;
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate', event=>event.preventDefault());
  win.webContents.on('will-attach-webview', event=>event.preventDefault());
  win.webContents.on('render-process-gone', ()=>requests.cancel());
  win.once('closed',()=>{ requests.cancel(); mainWindow=null; });
  win.once('ready-to-show',()=>win.show());
  win.loadFile(index).catch(()=>{
    dialog.showErrorBox('ZeroClave','无法打开内置页面，请检查应用包是否完整。');
    app.quit();
  });
}
app.setName('ZeroClave');
app.whenReady().then(()=>{installMenu();openWindow();}).catch(()=>{
  dialog.showErrorBox('ZeroClave','应用未能启动，请检查应用包是否完整。');
  app.quit();
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>requests.cancel());
