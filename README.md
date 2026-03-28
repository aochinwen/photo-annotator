# Photo Annotator

A desktop application for annotating photos with persistent SQLite database storage and PDF export capabilities.

## Features

- �️ **Desktop Application** - Native Electron app with full file system access
- 💾 **Persistent Storage** - SQLite database stores all annotations linked to absolute image file paths
- 📁 **Folder Selection** - Native folder picker for loading entire directories of images
- ✏️ **Drawing Tools** - Rectangle, circle, and text annotations with customizable properties
- 🎨 **Text Customization** - Adjustable font size (12-72px) and color picker for text annotations
- 📝 **Descriptions** - Add detailed descriptions to each annotation
- 🔄 **Image Navigation** - Browse through images with annotations automatically loaded from database
- 💬 **Interactive Tooltips** - Hover over annotations to see descriptions
- 📄 **PDF Export** - Generate PDFs with all annotated images and descriptions
- � **Data Persistence** - Annotations survive app restarts and are linked to image file paths

## Installation

```bash
npm install
```

After installation, rebuild native modules for Electron:
```bash
npx electron-rebuild
```

## Usage

### Development Mode

Start the Electron app in development mode:
```bash
npm run dev
```

This will:
1. Start the Vite dev server on `http://localhost:3001`
2. Launch the Electron app with DevTools open
3. Initialize the SQLite database in your system's app data folder

### Using the App

1. Click **"Select Folder"** to open the native folder picker
2. Choose a folder containing image files (JPEG, PNG, GIF, etc.)
3. Use the annotation tools:
   - **Rectangle**: Draw rectangular annotations
   - **Circle**: Draw circular annotations  
   - **Text**: Add text labels with custom size and color
4. After drawing, a popup appears to enter:
   - Display text (for text annotations)
   - Font size and color (for text annotations)
   - Description (optional, for all annotation types)
5. Navigate between images using arrow buttons
6. Hover over annotations to see their descriptions
7. Edit or delete annotations from the summary panel
8. Click **"Export to PDF"** to generate a PDF with all annotated images

### Building for Production

Build the app for your platform:
```bash
npm run build
```

This creates distributable packages in the `release/` folder.

## Database Location

Annotations are stored in a SQLite database at:
- **macOS**: `~/Library/Application Support/photo-annotator/annotations.db`
- **Windows**: `%APPDATA%/photo-annotator/annotations.db`
- **Linux**: `~/.config/photo-annotator/annotations.db`

## Tech Stack

- **Electron** - Desktop app framework
- **React 18** - UI framework
- **Fabric.js** - Canvas drawing library
- **better-sqlite3** - SQLite database (native module)
- **jsPDF** - PDF generation
- **Tailwind CSS** - Styling
- **Vite** - Build tool
- **Lucide React** - Icons

## Architecture

- **Main Process** (`electron/main.js`) - Electron window management and IPC handlers
- **Preload Script** (`electron/preload.js`) - Secure IPC bridge between main and renderer
- **Database Layer** (`electron/database.js`) - SQLite operations for annotations
- **Renderer Process** (`src/App.jsx`) - React UI with Fabric.js canvas

## Database Schema

**images** table:
- `id` - Primary key
- `file_path` - Absolute path to image file (unique)
- `created_at` - Timestamp

**annotations** table:
- `id` - Primary key
- `image_id` - Foreign key to images
- `annotation_id` - App-generated ID (Date.now())
- `type` - 'rect', 'circle', or 'text'
- `left_pos`, `top_pos` - Position coordinates
- `width`, `height` - For rectangles
- `radius` - For circles
- `text`, `font_size`, `color` - For text annotations
- `description` - User-entered description
- `created_at` - Timestamp
