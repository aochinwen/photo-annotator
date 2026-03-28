# New Features Added

## 1. Zoom and Pan

**Zoom:**
- Use **mouse wheel** to zoom in/out on the canvas
- Zoom range: 0.1x to 20x
- Zooms to the cursor position

**Pan:**
- Hold **Alt key** and drag to pan around the canvas
- Useful for navigating large images when zoomed in

## 2. Freehand Drawing

**Tool:**
- New **Freehand** button with pen icon (purple when active)
- Draw freely with your mouse/trackpad
- Annotations are saved to database with path data

**Customization (in Settings):**
- **Color picker** - Choose any color for freehand strokes
- **Width slider** - Adjust stroke width from 1px to 20px

## 3. Settings Page & Enhanced PDF Export

**Settings Page:**
- Click **Settings** button to open configuration modal
- Configure PDF export path (with Browse button)
- Customize freehand drawing color and width

**Enhanced PDF Export:**
- **Only annotated images** - PDF only includes images that have annotations
- **Compressed format** - Images compressed to 70% quality (JPEG)
- **Sidebar layout** - Each page shows:
  - Image on the left (65% width)
  - Annotations list on the right sidebar (30% width)
  - Numbered annotations with type and description
  - Image filename at bottom

**PDF Structure:**
- Gray sidebar background
- Numbered annotation list
- Type displayed (rect, circle, text content, freehand)
- Description in gray text below each annotation
- Compact layout to fit more annotations per page

## Database Updates

The SQLite database schema has been updated to support freehand drawings:
- Added `path_data` column (TEXT) - Stores JSON serialized path data
- Added `stroke_width` column (INTEGER) - Stores freehand stroke width

## Usage Tips

1. **Zoom Navigation:**
   - Scroll to zoom in/out
   - Alt+drag to pan when zoomed

2. **Freehand Drawing:**
   - Click Freehand button
   - Draw on canvas
   - Release to finish and add description

3. **PDF Export:**
   - Configure export path in Settings (optional)
   - Click "Export to PDF"
   - Only images with annotations will be included
   - Each page shows image + annotations sidebar

4. **Settings:**
   - Adjust freehand color/width before drawing
   - Set custom PDF export location
   - Changes apply immediately
