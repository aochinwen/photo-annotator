import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import {
  initDatabase,
  saveAnnotation,
  getAnnotations,
  updateAnnotation,
  deleteAnnotation,
  getAllImages,
  closeDatabase
} from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Load from Vite dev server in development, or built files in production
  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:3005');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Initialize database
  initDatabase();
  
  // Setup IPC handlers
  setupIpcHandlers();
  
  // Create window
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  closeDatabase();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  closeDatabase();
});

function setupIpcHandlers() {
  // Dialog: Select save location for PDF
  ipcMain.handle('dialog:selectSaveLocation', async (event, defaultName) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save PDF As',
      defaultPath: defaultName || 'annotated-images.pdf',
      filters: [
        { name: 'PDF Files', extensions: ['pdf'] }
      ]
    });

    if (result.canceled) {
      return null;
    }

    return result.filePath;
  });

  // File: Read raw bytes from disk (used for reliable PDF saving in Electron)
  ipcMain.handle('file:writeFile', async (event, { filePath, base64Data }) => {
    try {
      const buffer = Buffer.from(base64Data, 'base64');
      fs.writeFileSync(filePath, buffer);
      return { success: true };
    } catch (error) {
      console.error('Error writing file:', error);
      return { success: false, error: error.message };
    }
  });

  // Font: Dynamically subset a CJK font to the exact characters used in annotations.
  // This generates a minimal TTF (~20-80KB) on demand, covering every character
  // in the user's annotation text. Uses Python fontTools which is pre-installed on macOS.
  ipcMain.handle('font:subsetCJKFont', async (event, { text }) => {
    const { execFile } = await import('child_process');
    const os = await import('os');

    const srcFont = '/System/Library/Fonts/STHeiti Light.ttc';
    if (!fs.existsSync(srcFont)) {
      return { success: false, error: 'System CJK font not found at ' + srcFont };
    }

    const tmpOut = path.join(os.tmpdir(), `cjk-subset-${Date.now()}.ttf`);

    // Build Python script that subsets the font to the requested chars + ASCII
    const ascii = Array.from({length: 95}, (_, i) => String.fromCharCode(i + 32)).join('');
    const punctuation = '\u3000\u3001\u3002\uff0c\uff01\uff1f\u300a\u300b\u201c\u201d\u2018\u2019\u2026\u2014\uff1a\uff1b\uff08\uff09\u3010\u3011\uff5e';
    const allChars = [...new Set(ascii + punctuation + text)].join('');

    const script = `
import sys
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options
from fontTools.ttLib.tables import _c_m_a_p

chars = ${JSON.stringify(allChars)}
tt = TTFont(${JSON.stringify(srcFont)}, fontNumber=0)

opts = Options()
opts.layout_features = []
opts.name_IDs = [1, 4]
opts.drop_tables = ['GSUB', 'GPOS', 'GDEF', 'morx', 'kern', 'meta', 'ankr', 'trak', 'feat', 'bsln', 'prop', 'lcar', 'just', 'opbd', 'gcid']
opts.hinting = False
s = Subsetter(options=opts)
s.populate(text=chars)
s.subset(tt)

# Replace cmap with format 4 (jsPDF requires cmap format 4)
cmap_table = tt['cmap']
char_map = {}
for st in cmap_table.tables:
    char_map.update(st.cmap)

def make4(pid, eid):
    f = _c_m_a_p.cmap_format_4(4)
    f.platformID = pid; f.platEncID = eid; f.language = 0
    f.cmap = {cp: gn for cp, gn in char_map.items() if cp < 0x10000}
    return f

cmap_table.tables = [make4(0,3), make4(3,1)]
tt.save(${JSON.stringify(tmpOut)})
`.trim();

    return new Promise((resolve) => {
      execFile('python3', ['-c', script], { timeout: 30000 }, (err, stdout, stderr) => {
        if (err) {
          console.error('Font subset error:', stderr || err.message);
          resolve({ success: false, error: err.message });
          return;
        }
        try {
          const data = fs.readFileSync(tmpOut);
          fs.unlinkSync(tmpOut); // Clean up temp file
          const sizeKB = Math.round(data.length / 1024);
          console.log(`CJK font subset: ${sizeKB}KB for ${[...new Set(text)].length} unique chars`);
          resolve({ success: true, base64: data.toString('base64') });
        } catch (readErr) {
          resolve({ success: false, error: readErr.message });
        }
      });
    });
  });


  // Dialog: Open folder
  ipcMain.handle('dialog:openFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory']
    });

    if (result.canceled) {
      return null;
    }

    const folderPath = result.filePaths[0];
    const files = fs.readdirSync(folderPath);
    
    // Filter for image files
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'];
    const imageFiles = files
      .filter(file => {
        const ext = path.extname(file).toLowerCase();
        return imageExtensions.includes(ext);
      })
      .map(file => ({
        name: file,
        path: path.join(folderPath, file)
      }));

    return imageFiles;
  });

  // File: Read image as base64 data URL
  ipcMain.handle('file:readImage', async (event, filePath) => {
    try {
      const buffer = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      let mimeType = 'image/jpeg';
      
      if (ext === '.png') mimeType = 'image/png';
      else if (ext === '.gif') mimeType = 'image/gif';
      else if (ext === '.webp') mimeType = 'image/webp';
      else if (ext === '.bmp') mimeType = 'image/bmp';
      
      const base64 = buffer.toString('base64');
      return `data:${mimeType};base64,${base64}`;
    } catch (error) {
      console.error('Error reading image:', error);
      return null;
    }
  });

  // Database: Save annotation
  ipcMain.handle('db:saveAnnotation', async (event, data) => {
    try {
      const { imagePath, annotation } = data;
      const id = saveAnnotation(imagePath, annotation);
      return { success: true, id };
    } catch (error) {
      console.error('Error saving annotation:', error);
      return { success: false, error: error.message };
    }
  });

  // Database: Get annotations for an image
  ipcMain.handle('db:getAnnotations', async (event, imagePath) => {
    try {
      const annotations = getAnnotations(imagePath);
      return { success: true, annotations };
    } catch (error) {
      console.error('Error getting annotations:', error);
      return { success: false, error: error.message, annotations: [] };
    }
  });

  // Database: Update annotation
  ipcMain.handle('db:updateAnnotation', async (event, data) => {
    try {
      const { imagePath, annotationId, updates } = data;
      updateAnnotation(imagePath, annotationId, updates);
      return { success: true };
    } catch (error) {
      console.error('Error updating annotation:', error);
      return { success: false, error: error.message };
    }
  });

  // Database: Delete annotation
  ipcMain.handle('db:deleteAnnotation', async (event, data) => {
    try {
      const { imagePath, annotationId } = data;
      deleteAnnotation(imagePath, annotationId);
      return { success: true };
    } catch (error) {
      console.error('Error deleting annotation:', error);
      return { success: false, error: error.message };
    }
  });

  // Database: Get all images
  ipcMain.handle('db:getAllImages', async () => {
    try {
      const images = getAllImages();
      return { success: true, images };
    } catch (error) {
      console.error('Error getting all images:', error);
      return { success: false, error: error.message, images: [] };
    }
  });
}
