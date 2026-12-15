// Sandboxed preload. The main process owns the two system dialogs and all paths.
const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame && location.protocol === 'learningland:' && location.host === 'game') {
  function output(kind, pdfBytes, filename, landscape) {
    return ipcRenderer.invoke('learning-land:output', kind, pdfBytes, filename, landscape===true);
  }
  contextBridge.exposeInMainWorld('learningLandDesktop', {
    savePdf: (pdfBytes, filename) => output('pdf', pdfBytes, filename, false),
    print: (pdfBytes, filename, landscape) => output('print', pdfBytes, filename, landscape),
  });
}
