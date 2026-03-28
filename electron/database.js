import Database from 'better-sqlite3';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';

let db = null;

export function initDatabase() {
  const userDataPath = app.getPath('userData');
  const dbPath = path.join(userDataPath, 'annotations.db');
  
  // Ensure directory exists
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
  }
  
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  
  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_path TEXT UNIQUE NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    
    CREATE TABLE IF NOT EXISTS annotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      image_id INTEGER NOT NULL,
      annotation_id TEXT NOT NULL,
      type TEXT NOT NULL,
      left_pos REAL NOT NULL,
      top_pos REAL NOT NULL,
      width REAL,
      height REAL,
      radius REAL,
      text TEXT,
      font_size INTEGER,
      color TEXT,
      path_data TEXT,
      stroke_width INTEGER,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
    );
    
    CREATE INDEX IF NOT EXISTS idx_annotations_image_id ON annotations(image_id);
    CREATE INDEX IF NOT EXISTS idx_images_file_path ON images(file_path);
  `);
  
  // Migration: Add new columns if they don't exist
  try {
    const tableInfo = db.prepare("PRAGMA table_info(annotations)").all();
    const columnNames = tableInfo.map(col => col.name);
    
    if (!columnNames.includes('path_data')) {
      db.exec('ALTER TABLE annotations ADD COLUMN path_data TEXT');
      console.log('Added path_data column to annotations table');
    }
    
    if (!columnNames.includes('stroke_width')) {
      db.exec('ALTER TABLE annotations ADD COLUMN stroke_width INTEGER');
      console.log('Added stroke_width column to annotations table');
    }
  } catch (err) {
    console.error('Migration error:', err);
  }
  
  console.log('Database initialized at:', dbPath);
  return db;
}

export function getOrCreateImage(filePath) {
  const stmt = db.prepare('SELECT id FROM images WHERE file_path = ?');
  let image = stmt.get(filePath);
  
  if (!image) {
    const insert = db.prepare('INSERT INTO images (file_path) VALUES (?)');
    const result = insert.run(filePath);
    return result.lastInsertRowid;
  }
  
  return image.id;
}

export function saveAnnotation(imagePath, annotationData) {
  const imageId = getOrCreateImage(imagePath);
  
  const stmt = db.prepare(`
    INSERT INTO annotations (
      image_id, annotation_id, type, left_pos, top_pos, 
      width, height, radius, text, font_size, color, path_data, stroke_width, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  const result = stmt.run(
    imageId,
    annotationData.id,
    annotationData.type,
    annotationData.left || 0,
    annotationData.top || 0,
    annotationData.width || null,
    annotationData.height || null,
    annotationData.radius || null,
    annotationData.text || null,
    annotationData.fontSize || null,
    annotationData.color || null,
    annotationData.path ? JSON.stringify(annotationData.path) : null,
    annotationData.strokeWidth || null,
    annotationData.description || null
  );
  
  return result.lastInsertRowid;
}

export function getAnnotations(imagePath) {
  const stmt = db.prepare(`
    SELECT a.* FROM annotations a
    JOIN images i ON a.image_id = i.id
    WHERE i.file_path = ?
    ORDER BY a.created_at ASC
  `);
  
  const rows = stmt.all(imagePath);
  
  // Convert database format back to app format
  return rows.map(row => ({
    id: row.annotation_id,
    type: row.type,
    left: row.left_pos,
    top: row.top_pos,
    width: row.width,
    height: row.height,
    radius: row.radius,
    text: row.text,
    fontSize: row.font_size,
    color: row.color,
    path: row.path_data ? JSON.parse(row.path_data) : null,
    strokeWidth: row.stroke_width,
    description: row.description
  }));
}

export function updateAnnotation(imagePath, annotationId, updates) {
  const imageId = getOrCreateImage(imagePath);
  
  const fields = [];
  const values = [];
  
  if (updates.description !== undefined) {
    fields.push('description = ?');
    values.push(updates.description);
  }
  if (updates.left !== undefined) {
    fields.push('left_pos = ?');
    values.push(updates.left);
  }
  if (updates.top !== undefined) {
    fields.push('top_pos = ?');
    values.push(updates.top);
  }
  
  if (fields.length === 0) return;
  
  values.push(imageId, annotationId);
  
  const stmt = db.prepare(`
    UPDATE annotations 
    SET ${fields.join(', ')}
    WHERE image_id = ? AND annotation_id = ?
  `);
  
  stmt.run(...values);
}

export function deleteAnnotation(imagePath, annotationId) {
  const stmt = db.prepare(`
    DELETE FROM annotations 
    WHERE annotation_id = ? 
    AND image_id = (SELECT id FROM images WHERE file_path = ?)
  `);
  
  stmt.run(annotationId, imagePath);
}

export function getAllImages() {
  const stmt = db.prepare(`
    SELECT i.file_path, COUNT(a.id) as annotation_count
    FROM images i
    LEFT JOIN annotations a ON i.id = a.image_id
    GROUP BY i.id, i.file_path
    ORDER BY i.created_at DESC
  `);
  
  return stmt.all();
}

export function closeDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}
