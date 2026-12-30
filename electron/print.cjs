// Save the page's print view (the export the app just placed in #print-root) as a PDF file.
const { BrowserWindow, app, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

/** Only files this app saved may be opened or shown from the renderer. */
const saved = new Set();

const safeName = (s) => String(s || 'Scripture Study').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Scripture Study';

function initPrint() {
  ipcMain.handle('print:pdf', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const pageSize = opts && opts.pageSize === 'A4' ? 'A4' : 'Letter';
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save as PDF',
      defaultPath: path.join(app.getPath('documents'), safeName(opts && opts.title) + '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return null;
    // The window's dark background color would otherwise fill the page margins.
    const bg = win && win.getBackgroundColor();
    if (win) win.setBackgroundColor('#ffffff');
    let data;
    try {
      data = await e.sender.printToPDF({
        pageSize,
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: '<div style="width:100%;font-size:8px;color:#888;text-align:center;font-family:system-ui,sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
        generateTaggedPDF: true,
      });
    } finally {
      if (win && bg) win.setBackgroundColor(bg);
    }
    const file = filePath.toLowerCase().endsWith('.pdf') ? filePath : filePath + '.pdf';
    await fs.writeFile(file, data);
    saved.add(file);
    return file;
  });
  ipcMain.handle('print:open', async (_e, file) => {
    if (saved.has(file)) await shell.openPath(file);
  });
  ipcMain.handle('print:reveal', async (_e, file) => {
    if (saved.has(file)) shell.showItemInFolder(file);
  });
}

module.exports = { initPrint };
