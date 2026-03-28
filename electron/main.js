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

  // Font: Load the bundled CJK font for jsPDF Unicode text rendering
  ipcMain.handle('font:loadCJKFont', async () => {
    // Try bundled font first (electron/fonts/CJKFont.ttf)
    const candidates = [
      path.join(__dirname, 'fonts', 'CJKFont.ttf'),
      path.join(app.getAppPath(), 'electron', 'fonts', 'CJKFont.ttf'),
      path.join(process.resourcesPath || '', 'fonts', 'CJKFont.ttf'),
    ];
    for (const fontPath of candidates) {
      if (fs.existsSync(fontPath)) {
        try {
          const data = fs.readFileSync(fontPath);
          return { success: true, base64: data.toString('base64') };
        } catch (err) {
          console.error('Error reading CJK font:', fontPath, err);
        }
      }
    }
    return { success: false, error: 'CJK font not found' };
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
