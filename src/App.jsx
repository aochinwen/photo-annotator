import React, { useState, useRef, useEffect, useCallback } from 'react';
import { fabric } from 'fabric';
import { jsPDF } from 'jspdf';
import { 
  FolderOpen, 
  ChevronLeft, 
  ChevronRight, 
  Square, 
  Circle, 
  Type, 
  Download, 
  Trash2,
  Save,
  Pencil,
  Settings,
  Pen,
  Hand,
  MousePointer,
  RotateCcw
} from 'lucide-react';

function App() {
  const [images, setImages] = useState([]);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const fabricCanvasRef = useRef(null);
  const canvasInitialized = useRef(false);
  const [annotations, setAnnotations] = useState({});
  const annotationsRef = useRef({});
  const [drawMode, setDrawMode] = useState(null);
  const [selectedAnnotation, setSelectedAnnotation] = useState(null);
  const [description, setDescription] = useState('');
  const [editingAnnotationId, setEditingAnnotationId] = useState(null);
  const [editingDescription, setEditingDescription] = useState('');
  const [pendingAnnotation, setPendingAnnotation] = useState(null);
  const [pendingDescription, setPendingDescription] = useState('');
  const [pendingText, setPendingText] = useState('');
  const [textFontSize, setTextFontSize] = useState(24);
  const [textColor, setTextColor] = useState('#059669');
  const [hoverTooltip, setHoverTooltip] = useState({ visible: false, x: 0, y: 0, text: '' });
  const [freehandColor, setFreehandColor] = useState('#ef4444');
  const [freehandWidth, setFreehandWidth] = useState(3);
  const [showSettings, setShowSettings] = useState(false);
  const [pdfExportPath, setPdfExportPath] = useState('');
  const [jpegQuality, setJpegQuality] = useState(0.3);
  const [exportProgress, setExportProgress] = useState({ visible: false, current: 0, total: 0, phase: '' });
  const [isPanMode, setIsPanMode] = useState(true);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const canvasRef = useRef(null);
  const canvasWrapperRef = useRef(null);
  const fileInputRef = useRef(null);
  const pendingInputRef = useRef(null);
  const isPanModeRef = useRef(true);
  const isSelectionModeRef = useRef(false);
  const imagesRef = useRef([]);
  const currentImageIndexRef = useRef(0);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });
  const imageViewerRef = useRef(null); // for scroll-to on annotation list click

  // ── Config persistence ──────────────────────────────────────────────────────
  // Load settings from localStorage on first mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('photoAnnotatorConfig');
      if (saved) {
        const cfg = JSON.parse(saved);
        if (cfg.pdfExportPath !== undefined) setPdfExportPath(cfg.pdfExportPath);
        if (cfg.jpegQuality   !== undefined) setJpegQuality(cfg.jpegQuality);
        if (cfg.freehandColor !== undefined) setFreehandColor(cfg.freehandColor);
        if (cfg.freehandWidth !== undefined) setFreehandWidth(cfg.freehandWidth);
        if (cfg.textFontSize  !== undefined) setTextFontSize(cfg.textFontSize);
        if (cfg.textColor     !== undefined) setTextColor(cfg.textColor);
      }
    } catch (e) { /* ignore corrupt config */ }
  }, []);

  // Save settings whenever any config value changes
  useEffect(() => {
    try {
      localStorage.setItem('photoAnnotatorConfig', JSON.stringify({
        pdfExportPath, jpegQuality, freehandColor, freehandWidth, textFontSize, textColor
      }));
    } catch (e) { /* ignore write errors */ }
  }, [pdfExportPath, jpegQuality, freehandColor, freehandWidth, textFontSize, textColor]);
  // ────────────────────────────────────────────────────────────────────────────

  // Update refs when state changes
  useEffect(() => {
    isPanModeRef.current = isPanMode;
  }, [isPanMode]);

  useEffect(() => {
    isSelectionModeRef.current = isSelectionMode;
  }, [isSelectionMode]);

  useEffect(() => {
    imagesRef.current = images;
    currentImageIndexRef.current = currentImageIndex;
    console.log('Refs updated - images:', images.length, 'currentIndex:', currentImageIndex);
  }, [images, currentImageIndex]);

  // Handle canvas resize.
  // Depends on images.length because the left annotation panel (220px) only renders
  // when images are loaded — so the canvas wrapper width changes at that moment.
  // Without this dependency, canvasSize would be stale (full-width) while the
  // actual wrapper is 220px narrower, causing all annotation coordinates to be off.
  useEffect(() => {
    const updateCanvasSize = () => {
      if (canvasWrapperRef.current) {
        const wrapper = canvasWrapperRef.current;
        const width = wrapper.clientWidth;
        const height = Math.min(width * 0.75, 800); // 4:3 aspect ratio, max 800px height
        setCanvasSize({ width, height });
        
        if (fabricCanvasRef.current) {
          fabricCanvasRef.current.setWidth(width);
          fabricCanvasRef.current.setHeight(height);
          fabricCanvasRef.current.renderAll();
        }
      }
    };

    // Small delay on images change so the DOM has painted the panel before we measure
    const timer = setTimeout(updateCanvasSize, 0);
    window.addEventListener('resize', updateCanvasSize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateCanvasSize);
    };
  }, [images.length]); // re-run when panel appears/disappears

  useEffect(() => {
    if (canvasRef.current && !canvasInitialized.current) {
      canvasInitialized.current = true;
      const fabricCanvas = new fabric.Canvas(canvasRef.current, {
        width: canvasSize.width,
        height: canvasSize.height,
        backgroundColor: '#f3f4f6',
        perPixelTargetFind: false,
        selection: false // Disable default rectangle selection
      });
      fabricCanvasRef.current = fabricCanvas;

      // Enable zoom with mouse wheel
      fabricCanvas.on('mouse:wheel', function(opt) {
        const delta = opt.e.deltaY;
        let zoom = fabricCanvas.getZoom();
        zoom *= 0.999 ** delta;
        if (zoom > 20) zoom = 20;
        if (zoom < 0.1) zoom = 0.1;
        fabricCanvas.zoomToPoint({ x: opt.e.offsetX, y: opt.e.offsetY }, zoom);
        opt.e.preventDefault();
        opt.e.stopPropagation();
      });

      // Prevent context menu on all canvas elements
      const preventContextMenu = (e) => {
        e.preventDefault();
        return false;
      };
      fabricCanvas.upperCanvasEl.addEventListener('contextmenu', preventContextMenu);
      fabricCanvas.lowerCanvasEl.addEventListener('contextmenu', preventContextMenu);

      // Enable panning: Right-click OR Alt + drag OR pan mode active
      fabricCanvas.on('mouse:down', function(opt) {
        const evt = opt.e;
        const isRightClick = evt.button === 2;
        const panModeActive = isPanModeRef.current;
        const selectionModeActive = isSelectionModeRef.current;
        
        // Pan if: Right-click OR Alt key pressed OR (pan mode active AND not clicking on an object)
        // Don't pan if selection mode is active and clicking on an object (unless right-click)
        const shouldPan = isRightClick || evt.altKey === true || (panModeActive && !opt.target && !selectionModeActive);
        
        if (shouldPan) {
          this.isDragging = true;
          this.selection = false;
          this.lastPosX = evt.clientX;
          this.lastPosY = evt.clientY;
          evt.preventDefault();
          return false;
        }
      });

      fabricCanvas.on('mouse:move', function(opt) {
        if (this.isDragging) {
          const e = opt.e;
          const vpt = this.viewportTransform;
          vpt[4] += e.clientX - this.lastPosX;
          vpt[5] += e.clientY - this.lastPosY;
          this.requestRenderAll();
          this.lastPosX = e.clientX;
          this.lastPosY = e.clientY;
        }
      });

      fabricCanvas.on('mouse:up', function(opt) {
        this.setViewportTransform(this.viewportTransform);
        this.isDragging = false;
        this.selection = isSelectionModeRef.current;
      });

      const handleSelection = (e) => {
        const obj = e.selected?.[0];
        if (obj && obj.annotationId) {
          setSelectedAnnotation(obj.annotationId);
        }
      };

      fabricCanvas.on('selection:created', handleSelection);
      fabricCanvas.on('selection:updated', handleSelection);

      fabricCanvas.on('selection:cleared', () => {
        setSelectedAnnotation(null);
        setDescription('');
      });

      fabricCanvas.on('mouse:over', (e) => {
        const obj = e.target;
        if (obj && obj.annotationId) {
          const allAnnotations = annotationsRef.current;
          let desc = '';
          for (const key of Object.keys(allAnnotations)) {
            const found = allAnnotations[key].find(a => a.id === obj.annotationId);
            if (found) { desc = found.description || ''; break; }
          }
          if (desc) {
            const pointer = fabricCanvas.getPointer(e.e);
            const canvasEl = fabricCanvas.upperCanvasEl;
            const rect = canvasEl.getBoundingClientRect();
            setHoverTooltip({
              visible: true,
              x: e.e.clientX - rect.left,
              y: e.e.clientY - rect.top - 40,
              text: desc
            });
          }
        }
      });

      fabricCanvas.on('mouse:out', (e) => {
        if (e.target && e.target.annotationId) {
          setHoverTooltip(prev => ({ ...prev, visible: false }));
        }
      });

      fabricCanvas.on('object:modified', async (e) => {
        const obj = e.target;
        if (obj && obj.annotationId) {
          const imgOffset = fabricCanvas.imageOffset || { left: 0, top: 0 };
          const newLeft  = obj.left   - imgOffset.left;
          const newTop   = obj.top    - imgOffset.top;
          const newScaleX = obj.scaleX ?? 1;
          const newScaleY = obj.scaleY ?? 1;
          const newAngle  = obj.angle  ?? 0;

          // Compute actual displayed dimensions so they round-trip correctly
          const newWidth  = obj.width  !== undefined ? obj.width  * newScaleX : undefined;
          const newHeight = obj.height !== undefined ? obj.height * newScaleY : undefined;
          const newRadius = obj.radius !== undefined ? obj.radius * newScaleX : undefined;

          // Update local state — persist all geometry, not just position
          setAnnotations(prev => {
            const updated = { ...prev };
            for (const key of Object.keys(updated)) {
              updated[key] = updated[key].map(a => {
                if (a.id === obj.annotationId) {
                  return {
                    ...a,
                    left:   newLeft,
                    top:    newTop,
                    scaleX: newScaleX,
                    scaleY: newScaleY,
                    angle:  newAngle,
                    ...(newWidth  !== undefined && { width:  newWidth  }),
                    ...(newHeight !== undefined && { height: newHeight }),
                    ...(newRadius !== undefined && { radius: newRadius }),
                  };
                }
                return a;
              });
            }
            return updated;
          });

          // Sync all geometry to database
          if (window.electron) {
            const currentImages = imagesRef.current;
            const currentIndex  = currentImageIndexRef.current;
            const currentImage  = currentImages[currentIndex];
            if (currentImage) {
              try {
                await window.electron.updateAnnotation({
                  imagePath:    currentImage.path,
                  annotationId: obj.annotationId,
                  updates: {
                    left:   newLeft,
                    top:    newTop,
                    scaleX: newScaleX,
                    scaleY: newScaleY,
                    angle:  newAngle,
                    ...(newWidth  !== undefined && { width:  newWidth  }),
                    ...(newHeight !== undefined && { height: newHeight }),
                    ...(newRadius !== undefined && { radius: newRadius }),
                  }
                });
              } catch (err) {
                console.error('Failed to update annotation geometry:', err);
              }
            }
          }
        }
      });
    }

    return () => {
      // Don't dispose — React StrictMode will remount
    };
  }, [canvasSize]);

  useEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);

  // Keyboard navigation for arrow keys
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Only navigate if not typing in an input
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateImage('prev');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateImage('next');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentImageIndex, images.length]);

  useEffect(() => {
    if (fabricCanvasRef.current && images.length > 0) {
      const currentImage = images[currentImageIndex];
      loadImageOnCanvas(currentImage);
      // Load annotations from database when switching images
      if (window.electron && currentImage.path) {
        loadAnnotationsFromDB(currentImage.path);
      }
    }
  }, [currentImageIndex, images]);
  
  useEffect(() => {
    if (fabricCanvasRef.current && images.length > 0) {
      loadImageOnCanvas(images[currentImageIndex]);
    }
  }, [annotations]);

  const handleFolderSelect = async () => {
    if (!window.electron) {
      alert('This feature requires the Electron desktop app');
      return;
    }
    
    const imageFiles = await window.electron.openFolder();
    if (!imageFiles || imageFiles.length === 0) return;
    
    // Load images with their data URLs
    const imagesWithData = await Promise.all(
      imageFiles.map(async (file) => {
        const dataUrl = await window.electron.readImage(file.path);
        return { ...file, dataUrl };
      })
    );
    
    setImages(imagesWithData);
    setCurrentImageIndex(0);
    
    // Load annotations from database for ALL images in the folder
    if (imagesWithData.length > 0 && window.electron) {
      console.log(`Loading annotations for ${imagesWithData.length} images...`);
      const allAnnotations = {};
      for (const image of imagesWithData) {
        const result = await window.electron.getAnnotations(image.path);
        if (result.success && result.annotations.length > 0) {
          allAnnotations[image.path] = result.annotations;
          console.log(`Loaded ${result.annotations.length} annotations for ${image.name}`);
        }
      }
      if (Object.keys(allAnnotations).length > 0) {
        setAnnotations(allAnnotations);
      }
    }
  };

  const loadImageOnCanvas = (imageFile) => {
    const fc = fabricCanvasRef.current;
    if (!fc || !imageFile) return;

    fc.clear();
    
    // Use dataUrl directly from image object
    fabric.Image.fromURL(imageFile.dataUrl, (img) => {
        const scale = Math.min(
          canvasSize.width / img.width,
          canvasSize.height / img.height
        );
        img.scale(scale);
        const imgLeft = (canvasSize.width - img.width * scale) / 2;
        const imgTop = (canvasSize.height - img.height * scale) / 2;
        img.set({
          left: imgLeft,
          top: imgTop,
          selectable: false,
          evented: false
        });
        fc.add(img);
        fc.sendToBack(img);

        // Store image offset for annotation positioning
        fc.imageOffset = { left: imgLeft, top: imgTop };

        const savedAnnotations = annotationsRef.current[imageFile.path] || [];
        savedAnnotations.forEach((annotation, idx) => {
          addAnnotationToCanvas(annotation, idx + 1, imgLeft, imgTop);
        });

        fc.renderAll();
      });
  };

  const createLabel = (seqIndex) => {
    const labelCircle = new fabric.Circle({
      radius: 14,
      fill: '#1e40af',
      originX: 'center',
      originY: 'center'
    });
    const labelText = new fabric.Text(String(seqIndex), {
      fontSize: 14,
      fill: '#ffffff',
      fontWeight: 'bold',
      originX: 'center',
      originY: 'center'
    });
    return new fabric.Group([labelCircle, labelText], {
      originX: 'center',
      originY: 'center',
      selectable: false,
      evented: false,
      isLabel: true
    });
  };

  const addAnnotationToCanvas = (annotation, seqIndex, imageOffsetX = 0, imageOffsetY = 0) => {
    const fc = fabricCanvasRef.current;
    let shape;

    // Adjust annotation position by current image offset
    // Annotations are stored relative to image, need to add image offset for canvas display
    const adjustedLeft = annotation.left + imageOffsetX;
    const adjustedTop = annotation.top + imageOffsetY;

    if (annotation.type === 'rect') {
      shape = new fabric.Rect({
        left:    adjustedLeft,
        top:     adjustedTop,
        width:   annotation.width,
        height:  annotation.height,
        scaleX:  annotation.scaleX ?? 1,
        scaleY:  annotation.scaleY ?? 1,
        angle:   annotation.angle  ?? 0,
        fill: 'rgba(255,0,0,0.05)',
        stroke: '#ef4444',
        strokeWidth: 3,
        annotationId: annotation.id
      });
    } else if (annotation.type === 'circle') {
      shape = new fabric.Circle({
        left:   adjustedLeft,
        top:    adjustedTop,
        radius: annotation.radius,
        scaleX: annotation.scaleX ?? 1,
        scaleY: annotation.scaleY ?? 1,
        angle:  annotation.angle  ?? 0,
        fill: 'rgba(59,130,246,0.05)',
        stroke: '#3b82f6',
        strokeWidth: 3,
        annotationId: annotation.id
      });
    } else if (annotation.type === 'text') {
      shape = new fabric.Text(annotation.text, {
        left:     adjustedLeft,
        top:      adjustedTop,
        fontSize: annotation.fontSize || 24,
        fill:     annotation.color   || '#059669',
        scaleX:   annotation.scaleX  ?? 1,
        scaleY:   annotation.scaleY  ?? 1,
        angle:    annotation.angle   ?? 0,
        annotationId: annotation.id,
        selectable: true
      });
    } else if (annotation.type === 'freehand') {
      // Adjust path coordinates by image offset
      const adjustedPath = annotation.path.map(segment => {
        if (Array.isArray(segment) && segment.length > 0) {
          const command = segment[0];
          const coords = segment.slice(1).map((val, idx) => {
            if (typeof val === 'number') {
              return idx % 2 === 0 ? val + imageOffsetX : val + imageOffsetY;
            }
            return val;
          });
          return [command, ...coords];
        }
        return segment;
      });
      
      shape = new fabric.Path(adjustedPath, {
        stroke: annotation.color || '#ef4444',
        strokeWidth: annotation.strokeWidth || 3,
        fill: '',
        annotationId: annotation.id,
        selectable: true
      });
    }

    if (shape) {
      fc.add(shape);

      const label = createLabel(seqIndex);
      label.set({ left: shape.left - 10, top: shape.top - 10 });
      fc.add(label);

      shape._label = label;
      shape.on('moving', function () {
        label.set({ left: this.left - 10, top: this.top - 10 });
        label.setCoords();
      });
    }
  };

  const startDrawing = (mode) => {
    const fc = fabricCanvasRef.current;
    if (!fc) return;
    setDrawMode(mode);
    setIsPanMode(false); // Disable pan mode when annotation tool is selected
    setIsSelectionMode(false); // Disable selection mode when annotation tool is selected
    fc.isDrawingMode = false;

    if (mode === 'rect') {
      let rect, isDown, origX, origY;
      
      fc.on('mouse:down', function(o) {
        isDown = true;
        const pointer = fc.getPointer(o.e);
        origX = pointer.x;
        origY = pointer.y;
        rect = new fabric.Rect({
          left: origX,
          top: origY,
          width: 0,
          height: 0,
          fill: 'rgba(255,0,0,0.05)',
          stroke: '#ef4444',
          strokeWidth: 3
        });
        fc.add(rect);
      });

      fc.on('mouse:move', function(o) {
        if (!isDown) return;
        const pointer = fc.getPointer(o.e);
        if (origX > pointer.x) {
          rect.set({ left: pointer.x });
        }
        if (origY > pointer.y) {
          rect.set({ top: pointer.y });
        }
        rect.set({
          width: Math.abs(origX - pointer.x),
          height: Math.abs(origY - pointer.y)
        });
        fc.renderAll();
      });

      fc.on('mouse:up', function() {
        isDown = false;
        fc.off('mouse:down');
        fc.off('mouse:move');
        fc.off('mouse:up');
        
        const annotationId = Date.now().toString();
        rect.annotationId = annotationId;

        const canvasEl = fc.upperCanvasEl;
        const canvasRect = canvasEl.getBoundingClientRect();
        const popupX = rect.left + rect.width / 2;
        const popupY = rect.top + rect.height + 10;
        
        // Store annotation relative to image offset
        const imgOffset = fc.imageOffset || { left: 0, top: 0 };
        
        setPendingAnnotation({
          id: annotationId,
          type: 'rect',
          left: rect.left - imgOffset.left,
          top: rect.top - imgOffset.top,
          width: rect.width,
          height: rect.height,
          tempShape: rect,
          popupX,
          popupY
        });
        setPendingDescription('');
        setDrawMode(null);
        setTimeout(() => pendingInputRef.current?.focus(), 50);
      });
    } else if (mode === 'circle') {
      let circle, isDown, origX, origY;
      
      fc.on('mouse:down', function(o) {
        isDown = true;
        const pointer = fc.getPointer(o.e);
        origX = pointer.x;
        origY = pointer.y;
        circle = new fabric.Circle({
          left: origX,
          top: origY,
          radius: 0,
          fill: 'rgba(59,130,246,0.05)',
          stroke: '#3b82f6',
          strokeWidth: 3
        });
        fc.add(circle);
      });

      fc.on('mouse:move', function(o) {
        if (!isDown) return;
        const pointer = fc.getPointer(o.e);
        const radius = Math.sqrt(Math.pow(origX - pointer.x, 2) + Math.pow(origY - pointer.y, 2)) / 2;
        circle.set({ radius: radius });
        fc.renderAll();
      });

      fc.on('mouse:up', function() {
        isDown = false;
        fc.off('mouse:down');
        fc.off('mouse:move');
        fc.off('mouse:up');
        
        const annotationId = Date.now().toString();
        circle.annotationId = annotationId;

        const popupX = circle.left + circle.radius;
        const popupY = circle.top + circle.radius * 2 + 10;
        
        // Store annotation relative to image offset
        const imgOffset = fc.imageOffset || { left: 0, top: 0 };
        
        setPendingAnnotation({
          id: annotationId,
          type: 'circle',
          left: circle.left - imgOffset.left,
          top: circle.top - imgOffset.top,
          radius: circle.radius,
          tempShape: circle,
          popupX,
          popupY
        });
        setPendingDescription('');
        setDrawMode(null);
        setTimeout(() => pendingInputRef.current?.focus(), 50);
      });
    } else if (mode === 'text') {
      fc.on('mouse:down', function(o) {
        const pointer = fc.getPointer(o.e);
        const text = new fabric.Text('Text...', {
          left: pointer.x,
          top: pointer.y,
          fontSize: textFontSize,
          fill: textColor,
          opacity: 0.5
        });
        
        const annotationId = Date.now().toString();
        text.annotationId = annotationId;
        
        fc.add(text);

        const popupX = pointer.x;
        const popupY = pointer.y + textFontSize + 15;

        // Store annotation relative to image offset
        const imgOffset = fc.imageOffset || { left: 0, top: 0 };

        setPendingAnnotation({
          id: annotationId,
          type: 'text',
          left: pointer.x - imgOffset.left,
          top: pointer.y - imgOffset.top,
          fontSize: textFontSize,
          color: textColor,
          tempShape: text,
          popupX,
          popupY
        });
        setPendingText('');
        setPendingDescription('');
        setDrawMode(null);
        setTimeout(() => pendingInputRef.current?.focus(), 50);
        
        fc.off('mouse:down');
      });
    } else if (mode === 'freehand') {
      fc.isDrawingMode = true;
      fc.freeDrawingBrush.color = freehandColor;
      fc.freeDrawingBrush.width = freehandWidth;
      
      const pathCreatedHandler = function(o) {
        const path = o.path;
        const annotationId = Date.now().toString();
        path.annotationId = annotationId;
        
        fc.isDrawingMode = false;
        
        const bounds = path.getBoundingRect();
        const popupX = bounds.left + bounds.width / 2;
        const popupY = bounds.top + bounds.height + 10;
        
        // Store annotation relative to image offset
        const imgOffset = fc.imageOffset || { left: 0, top: 0 };
        
        // Adjust path coordinates to be relative to image
        const relativePath = path.path.map(segment => {
          if (Array.isArray(segment) && segment.length > 0) {
            const command = segment[0];
            const coords = segment.slice(1).map((val, idx) => {
              if (typeof val === 'number') {
                return idx % 2 === 0 ? val - imgOffset.left : val - imgOffset.top;
              }
              return val;
            });
            return [command, ...coords];
          }
          return segment;
        });
        
        setPendingAnnotation({
          id: annotationId,
          type: 'freehand',
          path: relativePath,
          color: freehandColor,
          strokeWidth: freehandWidth,
          tempShape: path,
          popupX,
          popupY
        });
        setPendingDescription('');
        setDrawMode(null);
        setTimeout(() => pendingInputRef.current?.focus(), 50);
        
        fc.off('path:created', pathCreatedHandler);
      };
      
      fc.on('path:created', pathCreatedHandler);
    }
  };

  const loadAnnotationsFromDB = async (imagePath) => {
    if (!window.electron) return;
    
    const result = await window.electron.getAnnotations(imagePath);
    if (result.success) {
      setAnnotations(prev => ({
        ...prev,
        [imagePath]: result.annotations
      }));
    }
  };

  const saveAnnotation = async (annotation) => {
    const currentImage = images[currentImageIndex];
    if (!currentImage) return;

    // Save to local state
    setAnnotations(prev => ({
      ...prev,
      [currentImage.path]: [...(prev[currentImage.path] || []), annotation]
    }));
    
    // Save to database if in Electron
    if (window.electron) {
      await window.electron.saveAnnotation({
        imagePath: currentImage.path,
        annotation
      });
    }
  };

  const confirmPendingAnnotation = () => {
    if (!pendingAnnotation) return;
    const { tempShape, popupX, popupY, ...annotationData } = pendingAnnotation;
    
    if (pendingAnnotation.type === 'text') {
      const displayText = pendingText.trim() || 'Text';
      if (tempShape) {
        tempShape.set({ text: displayText, opacity: 1 });
        fabricCanvasRef.current?.renderAll();
      }
      saveAnnotation({ ...annotationData, text: displayText, description: pendingDescription });
    } else if (pendingAnnotation.type === 'freehand') {
      saveAnnotation({ ...annotationData, description: pendingDescription });
    } else {
      saveAnnotation({ ...annotationData, description: pendingDescription });
    }
    
    setPendingAnnotation(null);
    setPendingDescription('');
    setPendingText('');
  };

  const cancelPendingAnnotation = () => {
    if (!pendingAnnotation) return;
    const fc = fabricCanvasRef.current;
    if (fc && pendingAnnotation.tempShape) {
      fc.remove(pendingAnnotation.tempShape);
      fc.renderAll();
    }
    setPendingAnnotation(null);
    setPendingDescription('');
    setPendingText('');
  };

  const updateDescription = async () => {
    if (!selectedAnnotation) return;
    
    const currentImage = images[currentImageIndex];
    if (!currentImage) return;

    setAnnotations(prev => ({
      ...prev,
      [currentImage.path]: (prev[currentImage.path] || []).map(a => 
        a.id === selectedAnnotation ? { ...a, description } : a
      )
    }));
    
    // Sync with database
    if (window.electron) {
      await window.electron.updateAnnotation({
        imagePath: currentImage.path,
        annotationId: selectedAnnotation,
        updates: { description }
      });
    }

    const fc = fabricCanvasRef.current;
    const activeObj = fc?.getActiveObject();
    if (activeObj && activeObj.type === 'i-text') {
      const updatedAnnotations = annotations[currentImage.path].map(a => 
        a.id === selectedAnnotation ? { ...a, text: activeObj.text } : a
      );
      setAnnotations(prev => ({
        ...prev,
        [currentImage.path]: updatedAnnotations
      }));
    }
  };

  const deleteAnnotation = () => {
    if (!selectedAnnotation) return;
    deleteAnnotationById(selectedAnnotation);
  };

  const deleteAnnotationById = async (annotationId) => {
    const currentImage = images[currentImageIndex];
    if (!currentImage) return;

    setAnnotations(prev => ({
      ...prev,
      [currentImage.path]: (prev[currentImage.path] || []).filter(a => a.id !== annotationId)
    }));
    
    // Sync with database
    if (window.electron) {
      await window.electron.deleteAnnotation({
        imagePath: currentImage.path,
        annotationId
      });
    }

    if (selectedAnnotation === annotationId) {
      setSelectedAnnotation(null);
      setDescription('');
    }
    if (editingAnnotationId === annotationId) {
      setEditingAnnotationId(null);
      setEditingDescription('');
    }
  };

  const startEditAnnotation = (annotation) => {
    setEditingAnnotationId(annotation.id);
    setEditingDescription(annotation.description || '');
  };

  const saveEditAnnotation = async () => {
    if (!editingAnnotationId) return;
    const currentImage = images[currentImageIndex];
    if (!currentImage) return;

    setAnnotations(prev => ({
      ...prev,
      [currentImage.path]: (prev[currentImage.path] || []).map(a =>
        a.id === editingAnnotationId ? { ...a, description: editingDescription } : a
      )
    }));
    
    // Sync with database
    if (window.electron) {
      await window.electron.updateAnnotation({
        imagePath: currentImage.path,
        annotationId: editingAnnotationId,
        updates: { description: editingDescription }
      });
    }
    
    setEditingAnnotationId(null);
    setEditingDescription('');
  };

  /**
   * Register the bundled CJK font with a jsPDF instance so Chinese/Unicode
   * characters render as real selectable text in the PDF (not images).
   * Falls back to helvetica if the font could not be loaded.
   *
   * @param {jsPDF} pdf
   * @param {string|null} fontBase64  base64-encoded TTF, or null
   * @returns {string}  font name to use ('CJKFont' or 'helvetica')
   */
  const registerCJKFont = (pdf, fontBase64) => {
    if (!fontBase64) return 'helvetica';
    try {
      pdf.addFileToVFS('CJKFont.ttf', fontBase64);
      pdf.addFont('CJKFont.ttf', 'CJKFont', 'normal');
      return 'CJKFont';
    } catch (err) {
      console.warn('Failed to register CJK font, falling back to helvetica:', err);
      return 'helvetica';
    }
  };

  const exportToPDF = async () => {
    // Filter images that have annotations
    const annotatedImages = images.filter(img => {
      const imgAnnotations = annotations[img.path] || [];
      return imgAnnotations.length > 0;
    });

    if (annotatedImages.length === 0) {
      alert('No annotated images to export!');
      return;
    }

    const totalImages = annotatedImages.length;
    const totalPDFs = Math.ceil(totalImages / 10);

    // Show progress modal immediately
    setExportProgress({ visible: true, current: 0, total: totalImages, phase: 'Preparing fonts…' });

    // Collect ALL annotation text across all images so we can generate
    // a font subset that covers every character in the export
    let allAnnotationText = '';
    annotatedImages.forEach(img => {
      (annotations[img.path] || []).forEach(ann => {
        if (ann.text) allAnnotationText += ann.text;
        if (ann.description) allAnnotationText += ann.description;
      });
    });

    // Dynamically subset the CJK font to exactly the characters used.
    // Result is a tiny TTF (~20-80KB) that jsPDF can embed for real, searchable text.
    let cjkFontBase64 = null;
    if (window.electron?.subsetCJKFont && allAnnotationText.length > 0) {
      setExportProgress(p => ({ ...p, phase: 'Generating font subset…' }));
      const fontResult = await window.electron.subsetCJKFont(allAnnotationText);
      if (fontResult.success) {
        cjkFontBase64 = fontResult.base64;
        console.log('CJK font subset loaded, size:', Math.round(fontResult.base64.length * 0.75 / 1024), 'KB');
      } else {
        console.warn('CJK font subset failed:', fontResult.error);
      }
    }

    // Constants for PDF export
    const MAX_IMAGES_PER_PDF = 10;
    const JPEG_QUALITY = jpegQuality;  // from settings
    const MAX_IMAGE_DIMENSION = 1000;
    
    if (totalImages > MAX_IMAGES_PER_PDF) {
      console.warn(`Splitting export into ${totalPDFs} PDFs with max ${MAX_IMAGES_PER_PDF} images each`);
    }
    
    // Process images in batches and create multiple PDFs if needed
    const baseFilename = pdfExportPath || 'annotated-images.pdf';
    const filenameParts = baseFilename.split('.');
    const extension = filenameParts.pop();
    const nameWithoutExt = filenameParts.join('.');
    
    let currentPdfIndex = 0;
    let currentImageInBatch = 0;
    let pdf = new jsPDF('p', 'mm', 'a4');
    // Register CJK font in the first PDF
    let sidebarFont = registerCJKFont(pdf, cjkFontBase64);
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    
    for (let i = 0; i < annotatedImages.length; i++) {
      // Update progress
      setExportProgress({ visible: true, current: i, total: totalImages, phase: `Exporting image ${i + 1} of ${totalImages}…` });

      // Start a new PDF if we've reached the batch limit
      if (currentImageInBatch >= MAX_IMAGES_PER_PDF && currentImageInBatch > 0) {
        // Save current PDF
        setExportProgress(p => ({ ...p, phase: `Saving PDF part ${currentPdfIndex + 1}…` }));
        await savePdf(pdf, currentPdfIndex, nameWithoutExt, extension, totalPDFs);
        
        // Create new PDF
        currentPdfIndex++;
        currentImageInBatch = 0;
        pdf = new jsPDF('p', 'mm', 'a4');
        // Re-register the CJK font in the fresh PDF instance
        sidebarFont = registerCJKFont(pdf, cjkFontBase64);
      }
      
      if (currentImageInBatch > 0) pdf.addPage();
      
      const imageFile = annotatedImages[i];
      
      await new Promise((resolve) => {
        const processImage = async () => {
          const img = new Image();
          
          img.onload = () => {
            // Calculate scale to fit within max dimension
            let scaleToFit = 1;
            if (img.width > MAX_IMAGE_DIMENSION || img.height > MAX_IMAGE_DIMENSION) {
              scaleToFit = MAX_IMAGE_DIMENSION / Math.max(img.width, img.height);
            }
            
            // Resize canvas for smaller output
            const exportWidth = Math.round(img.width * scaleToFit);
            const exportHeight = Math.round(img.height * scaleToFit);
            
            // Create smaller canvas for export
            const exportCanvas = document.createElement('canvas');
            exportCanvas.width = exportWidth;
            exportCanvas.height = exportHeight;
            const exportCtx = exportCanvas.getContext('2d');
            exportCtx.drawImage(img, 0, 0, exportWidth, exportHeight);
            
            const fabricCanvas = new fabric.Canvas(exportCanvas);
            fabricCanvas.setWidth(exportWidth);
            fabricCanvas.setHeight(exportHeight);
            
            fabric.Image.fromURL(imageFile.dataUrl, (fabricImg) => {
              // Set origin to top-left so scaling happens from corner
              fabricImg.set({
                originX: 'left',
                originY: 'top',
                scaleX: scaleToFit,
                scaleY: scaleToFit
              });
              fabricCanvas.add(fabricImg);
              fabricCanvas.sendToBack(fabricImg);
              
              // Calculate how the image was scaled in the app's canvas
              const appCanvasScale = Math.min(canvasSize.width / img.width, canvasSize.height / img.height);
              const displayedWidth = img.width * appCanvasScale;
              const displayedHeight = img.height * appCanvasScale;
              
              // Scale factor from displayed size to export size
              const scaleX = exportWidth / displayedWidth;
              const scaleY = exportHeight / displayedHeight;
              
              // Image offset in the app canvas (centered)
              const offsetX = (canvasSize.width - displayedWidth) / 2;
              const offsetY = (canvasSize.height - displayedHeight) / 2;
              
              console.log(`Image ${i + 1}: ${imageFile.name}`);
              console.log(`  Full size: ${img.width}x${img.height}`);
              console.log(`  Export size: ${exportWidth}x${exportHeight}`);
              console.log(`  Scale factors: ${scaleX}x${scaleY}`);
              
              const imageAnnotations = annotations[imageFile.path] || [];
              imageAnnotations.forEach((annotation, idx) => {
                let shape;
                // Annotations are stored RELATIVE to the image (imageOffset already subtracted at draw time).
                // In export we only need to scale by (exportSize / displayedSize) — no offset subtraction needed.
                if (annotation.type === 'rect') {
                  shape = new fabric.Rect({
                    left: annotation.left * scaleX,
                    top: annotation.top * scaleY,
                    width: annotation.width * scaleX,
                    height: annotation.height * scaleY,
                    fill: 'transparent',
                    stroke: '#ef4444',
                    strokeWidth: 3 * Math.max(scaleX, scaleY)
                  });
                } else if (annotation.type === 'circle') {
                  if (Math.abs(scaleX - scaleY) < 0.01) {
                    shape = new fabric.Circle({
                      left: annotation.left * scaleX,
                      top: annotation.top * scaleY,
                      radius: annotation.radius * scaleX,
                      fill: 'transparent',
                      stroke: '#3b82f6',
                      strokeWidth: 3 * scaleX
                    });
                  } else {
                    shape = new fabric.Ellipse({
                      left: annotation.left * scaleX,
                      top: annotation.top * scaleY,
                      rx: annotation.radius * scaleX,
                      ry: annotation.radius * scaleY,
                      fill: 'transparent',
                      stroke: '#3b82f6',
                      strokeWidth: 3 * Math.max(scaleX, scaleY)
                    });
                  }
                } else if (annotation.type === 'text') {
                  shape = new fabric.Text(annotation.text, {
                    left: annotation.left * scaleX,
                    top: annotation.top * scaleY,
                    fontSize: (annotation.fontSize || 24) * Math.max(scaleX, scaleY),
                    fill: annotation.color || '#059669'
                  });
                } else if (annotation.type === 'freehand') {
                  if (annotation.path && Array.isArray(annotation.path)) {
                    const scaledPath = annotation.path.map(segment => {
                      if (Array.isArray(segment) && segment.length > 0) {
                        const command = segment[0];
                        const coords = segment.slice(1).map((val, idx) => {
                          if (typeof val === 'number') {
                            return idx % 2 === 0 ? val * scaleX : val * scaleY;
                          }
                          return val;
                        });
                        return [command, ...coords];
                      }
                      return segment;
                    });
                    
                    try {
                      shape = new fabric.Path(scaledPath, {
                        stroke: annotation.color || '#ef4444',
                        strokeWidth: (annotation.strokeWidth || 3) * Math.max(scaleX, scaleY),
                        fill: '',
                        objectCaching: false
                      });
                    } catch (err) {
                      console.error('Error creating freehand path:', err);
                    }
                  }
                }
                
                if (shape) {
                  fabricCanvas.add(shape);
                  
                  // Add ID label for each annotation (scaled)
                  const labelScale = Math.max(scaleX, scaleY);
                  const labelCircle = new fabric.Circle({
                    radius: 14 * labelScale,
                    fill: '#1e40af',
                    left: shape.left - 10 * labelScale,
                    top: shape.top - 10 * labelScale,
                    originX: 'center',
                    originY: 'center'
                  });
                  const labelText = new fabric.Text(String(idx + 1), {
                    fontSize: 14 * labelScale,
                    fill: '#ffffff',
                    fontWeight: 'bold',
                    left: shape.left - 10 * labelScale,
                    top: shape.top - 10 * labelScale,
                    originX: 'center',
                    originY: 'center'
                  });
                  fabricCanvas.add(labelCircle);
                  fabricCanvas.add(labelText);
                }
              });
              
              // Force render and wait a bit for fabric to complete
              fabricCanvas.renderAll();
              
              // Small delay to ensure rendering completes
              setTimeout(() => {
                // Use very aggressive compression for <1MB per image
                const imgData = fabricCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
                
                // Log size for debugging
                const dataSizeMB = (imgData.length * 0.75) / 1024 / 1024;
                console.log(`Image ${i + 1} data URL size: ${dataSizeMB.toFixed(2)} MB (quality: ${JPEG_QUALITY})`);
                
                // Layout: Image on left (65%), annotations sidebar on right (27%)
                const imageWidth = pageWidth * 0.65;
                
                const imgHeight = (exportHeight * imageWidth) / exportWidth;
                const maxImgHeight = pageHeight - 20;
                const finalImgHeight = Math.min(imgHeight, maxImgHeight);
                
                pdf.addImage(imgData, 'JPEG', 10, 10, imageWidth, finalImgHeight);

                // ── Real-text sidebar using embedded CJK font ──
                // Text is now real PDF text: searchable, copyable, renders at any zoom.
                const sidebarX  = pageWidth * 0.68;
                const sidebarWidth = pageWidth * 0.27;

                // Sidebar background
                pdf.setFillColor(245, 247, 250);
                pdf.rect(sidebarX, 10, sidebarWidth, pageHeight - 20, 'F');

                // Left accent bar
                pdf.setDrawColor(59, 130, 246);
                pdf.setLineWidth(0.5);
                pdf.line(sidebarX, 10, sidebarX, pageHeight - 10);

                // Title
                pdf.setFont(sidebarFont, 'normal');
                pdf.setFontSize(10);
                pdf.setTextColor(30, 41, 59);
                pdf.text('Annotations', sidebarX + 3, 18);

                // Divider
                pdf.setDrawColor(203, 213, 225);
                pdf.setLineWidth(0.3);
                pdf.line(sidebarX + 2, 21, sidebarX + sidebarWidth - 2, 21);

                let yPos = 27;          // mm
                const lineH  = 5;      // mm per line of text
                const indent = sidebarX + 10;
                const maxW   = sidebarWidth - 12; // wrap width in mm

                imageAnnotations.forEach((annotation, idx) => {
                  if (yPos > pageHeight - 15) return;

                  // ① Numbered badge
                  pdf.setFillColor(30, 64, 175);
                  pdf.circle(sidebarX + 4, yPos - 1.5, 3, 'F');
                  pdf.setFont('helvetica', 'bold');
                  pdf.setFontSize(6);
                  pdf.setTextColor(255, 255, 255);
                  pdf.text(String(idx + 1), sidebarX + 4, yPos - 0.5, { align: 'center' });

                  // ② Type / inline text label
                  pdf.setFont(sidebarFont, 'normal');
                  pdf.setFontSize(9);
                  pdf.setTextColor(51, 65, 85);
                  const typeText = annotation.type === 'text'
                    ? `"${annotation.text}"`
                    : annotation.type.charAt(0).toUpperCase() + annotation.type.slice(1);
                  const typeLines = pdf.splitTextToSize(typeText, maxW);
                  pdf.text(typeLines, indent, yPos);
                  yPos += typeLines.length * lineH;

                  // ③ Description — CJK characters render correctly via the bundled font
                  if (annotation.description && yPos <= pageHeight - 15) {
                    pdf.setFontSize(7.5);
                    pdf.setTextColor(100, 116, 139);
                    const descLines = pdf.splitTextToSize(annotation.description, maxW);
                    pdf.text(descLines, indent, yPos);
                    yPos += descLines.length * (lineH - 0.5);
                  }

                  yPos += 3; // gap between entries

                  // Separator
                  if (idx < imageAnnotations.length - 1 && yPos <= pageHeight - 15) {
                    pdf.setDrawColor(226, 232, 240);
                    pdf.setLineWidth(0.2);
                    pdf.line(sidebarX + 2, yPos - 1, sidebarX + sidebarWidth - 2, yPos - 1);
                  }
                });

                // Filename footer (Latin — helvetica is fine)
                pdf.setFontSize(6.5);
                pdf.setFont('helvetica', 'normal');
                pdf.setTextColor(120, 120, 120);
                const filename = imageFile.name.length > 30 ? imageFile.name.substring(0, 27) + '...' : imageFile.name;
                pdf.text(filename, 10, pageHeight - 5);
                pdf.setTextColor(0, 0, 0);

                currentImageInBatch++; // increment BEFORE resolve so loop sees updated value
                resolve();
              }, 100);
            });
          };
          
          img.src = imageFile.dataUrl;
        };
        processImage();
      });
    }
    
    // Save the last PDF
    if (currentImageInBatch > 0 || annotatedImages.length === 1) {
      setExportProgress(p => ({ ...p, phase: totalPDFs > 1 ? `Saving PDF part ${currentPdfIndex + 1}…` : 'Saving PDF…', current: totalImages }));
      await savePdf(pdf, currentPdfIndex, nameWithoutExt, extension, totalPDFs);
    }
    
    // Dismiss progress modal and notify
    setExportProgress({ visible: false, current: 0, total: 0, phase: '' });
    if (totalPDFs > 1) {
      alert(`Exported ${totalImages} images into ${totalPDFs} PDF files:\n${nameWithoutExt}-part1.${extension} through ${nameWithoutExt}-part${totalPDFs}.${extension}`);
    } else {
      alert(`Export complete! PDF saved successfully.`);
    }
  };
  
  // Helper function to save a PDF with proper naming.
  // In Electron: uses native fs.writeFile via IPC — reliable for multiple sequential saves.
  // In browser: falls back to blob URL + link.click() download.
  const savePdf = async (pdf, index, nameWithoutExt, extension, total) => {
    const suffix = total > 1 ? `-part${index + 1}` : '';
    const filename = `${nameWithoutExt}${suffix}.${extension}`;
    
    try {
      const arrayBuffer = pdf.output('arraybuffer');
      
      if (window.electron?.writeFile) {
        // --- Electron path: write bytes directly to disk via main process ---
        // Convert ArrayBuffer → base64 for IPC transport
        const uint8 = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let b = 0; b < uint8.byteLength; b++) binary += String.fromCharCode(uint8[b]);
        const base64 = btoa(binary);
        const result = await window.electron.writeFile(filename, base64);
        if (!result.success) throw new Error(result.error);
        console.log(`PDF part ${index + 1}/${total} written to disk:`, filename,
          'size:', (arrayBuffer.byteLength / 1024 / 1024).toFixed(2), 'MB');
      } else {
        // --- Browser fallback: blob URL download ---
        const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        // Delay revoke so the browser download manager has time to pick up the URL
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        console.log(`PDF part ${index + 1}/${total} download triggered:`, filename,
          'size:', (blob.size / 1024 / 1024).toFixed(2), 'MB');
      }
    } catch (err) {
      console.error(`Failed to export PDF part ${index + 1}:`, err);
      throw err;
    }
  };

  const navigateImage = (direction) => {
    if (direction === 'prev' && currentImageIndex > 0) {
      setCurrentImageIndex(currentImageIndex - 1);
    } else if (direction === 'next' && currentImageIndex < images.length - 1) {
      setCurrentImageIndex(currentImageIndex + 1);
    }
    setSelectedAnnotation(null);
    setDescription('');
  };

  const centerOnAnnotation = (annotation, imageIndex) => {
    // Switch to the correct image if needed
    if (imageIndex !== currentImageIndex) {
      setCurrentImageIndex(imageIndex);
    }
    
    // Scroll the image viewer into view
    imageViewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

    // Wait for image to load then center on annotation
    setTimeout(() => {
      const fc = fabricCanvasRef.current;
      if (!fc) return;
      
      // Find the annotation object on canvas
      const objects = fc.getObjects();
      const targetObj = objects.find(obj => obj.annotationId === annotation.id);
      
      if (targetObj) {
        // Get canvas center
        const canvasCenterX = fc.width / 2;
        const canvasCenterY = fc.height / 2;
        
        // Get object center
        const objCenterX = targetObj.left + (targetObj.width || 0) / 2;
        const objCenterY = targetObj.top + (targetObj.height || 0) / 2;
        
        // Calculate pan to center the object
        const zoom = fc.getZoom();
        const panX = canvasCenterX - objCenterX * zoom;
        const panY = canvasCenterY - objCenterY * zoom;
        
        // Apply pan
        const vpt = fc.viewportTransform;
        vpt[4] = panX;
        vpt[5] = panY;
        fc.setViewportTransform(vpt);
        
        // Select the annotation
        fc.setActiveObject(targetObj);
        setSelectedAnnotation(annotation.id);
        fc.renderAll();
      }
    }, 100);
  };

  const resetView = () => {
    const fc = fabricCanvasRef.current;
    if (!fc) return;
    
    // Reset zoom to 1x and center the viewport
    fc.setViewportTransform([1, 0, 0, 1, 0, 0]);
    fc.setZoom(1);
    fc.renderAll();
    
    // Reload the current image to re-center it
    const currentImage = images[currentImageIndex];
    if (currentImage) {
      loadImageOnCanvas(currentImage);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100">

      {/* ── Export Progress Modal ── */}
      {exportProgress.visible && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <div style={{
            background: 'white', borderRadius: 16, padding: '36px 44px',
            width: 400, boxShadow: '0 24px 64px rgba(0,0,0,0.4)',
            display: 'flex', flexDirection: 'column', gap: 20
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{
                width: 40, height: 40, borderRadius: '50%',
                background: 'linear-gradient(135deg, #3b82f6, #6366f1)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0
              }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="14,2 14,8 20,8"/>
                </svg>
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16, color: '#0f172a' }}>Exporting PDF</div>
                <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>{exportProgress.phase}</div>
              </div>
            </div>

            {/* Progress bar */}
            <div>
              <div style={{
                display: 'flex', justifyContent: 'space-between',
                fontSize: 12, color: '#94a3b8', marginBottom: 8
              }}>
                <span>Progress</span>
                <span>{exportProgress.current} / {exportProgress.total} images</span>
              </div>
              <div style={{
                height: 8, background: '#e2e8f0', borderRadius: 99, overflow: 'hidden'
              }}>
                <div style={{
                  height: '100%', borderRadius: 99,
                  background: 'linear-gradient(90deg, #3b82f6, #6366f1)',
                  width: exportProgress.total > 0
                    ? `${Math.max(4, (exportProgress.current / exportProgress.total) * 100)}%`
                    : '4%',
                  transition: 'width 0.4s ease'
                }}/>
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#94a3b8', textAlign: 'center' }}>
              Please wait — do not close the window
            </div>
          </div>
        </div>
      )}

      <div className="container mx-auto p-6">
        <h1 className="text-3xl font-bold text-gray-800 mb-6">Photo Annotator</h1>
        
        <div ref={imageViewerRef} className="bg-white rounded-lg shadow-lg p-6 mb-6">
          <div className="flex items-center gap-4 mb-4">
            <button
              onClick={handleFolderSelect}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
            >
              <FolderOpen size={20} />
              Select Folder
            </button>
            
            {images.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigateImage('prev')}
                  disabled={currentImageIndex === 0}
                  className="p-2 bg-gray-200 rounded-lg hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={20} />
                </button>
                <span className="text-gray-700 font-medium">
                  {currentImageIndex + 1} / {images.length}
                </span>
                <button
                  onClick={() => navigateImage('next')}
                  disabled={currentImageIndex === images.length - 1}
                  className="p-2 bg-gray-200 rounded-lg hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ChevronRight size={20} />
                </button>
                <button
                  onClick={resetView}
                  className="flex items-center gap-1 px-3 py-2 bg-gray-200 rounded-lg hover:bg-gray-300 transition ml-2"
                  title="Reset view (center and zoom to fit)"
                >
                  <RotateCcw size={16} />
                  <span className="text-sm">Reset</span>
                </button>
              </div>
            )}
            
            {images.length > 0 && (
              <button
                onClick={exportToPDF}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition ml-auto"
              >
                <Download size={20} />
                Export to PDF
              </button>
            )}
          </div>

          {images.length > 0 && (
            <div className="text-sm text-gray-600 mb-4">
              Current: {images[currentImageIndex]?.name}
            </div>
          )}

          <div className="flex gap-2 mb-4">
            <button
              onClick={() => {
                setIsPanMode(true);
                setIsSelectionMode(false);
                setDrawMode(null);
                if (fabricCanvasRef.current) {
                  fabricCanvasRef.current.selection = false;
                }
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                isPanMode && !isSelectionMode ? 'bg-blue-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <Hand size={20} />
              Pan
            </button>
            <button
              onClick={() => {
                setIsSelectionMode(true);
                setIsPanMode(false);
                setDrawMode(null);
                if (fabricCanvasRef.current) {
                  fabricCanvasRef.current.selection = true;
                }
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                isSelectionMode ? 'bg-purple-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <MousePointer size={20} />
              Select
            </button>
            <button
              onClick={() => startDrawing('rect')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                drawMode === 'rect' ? 'bg-red-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <Square size={20} />
              Rectangle
            </button>
            <button
              onClick={() => startDrawing('circle')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                drawMode === 'circle' ? 'bg-blue-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <Circle size={20} />
              Circle
            </button>
            <button
              onClick={() => startDrawing('text')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                drawMode === 'text' ? 'bg-green-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <Type size={20} />
              Text
            </button>
            <button
              onClick={() => startDrawing('freehand')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg transition ${
                drawMode === 'freehand' ? 'bg-purple-600 text-white' : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              <Pen size={20} />
              Freehand
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-2 px-4 py-2 bg-gray-200 rounded-lg hover:bg-gray-300 transition"
            >
              <Settings size={20} />
              Settings
            </button>
            {selectedAnnotation && (
              <button
                onClick={deleteAnnotation}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition ml-auto"
              >
                <Trash2 size={20} />
                Delete
              </button>
            )}
          </div>

          {/* ── Viewer row: left annotation panel + canvas ── */}
          <div className="flex gap-3 mb-4">

            {/* Left Annotation Panel */}
            {images.length > 0 && (() => {
              const curAnnotations = annotations[images[currentImageIndex]?.path] || [];
              return (
                <div style={{
                  width: 220, flexShrink: 0,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  display: 'flex', flexDirection: 'column',
                  maxHeight: canvasSize.height,
                  overflow: 'hidden'
                }}>
                  {/* Panel header */}
                  <div style={{
                    padding: '10px 12px', borderBottom: '1px solid #e2e8f0',
                    background: '#f1f5f9', flexShrink: 0
                  }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#1e293b' }}>Annotations</div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                      {images[currentImageIndex]?.name}
                    </div>
                  </div>

                  {/* Annotation list */}
                  <div style={{ overflowY: 'auto', flex: 1, padding: '8px 8px' }}>
                    {curAnnotations.length === 0 ? (
                      <div style={{ color: '#94a3b8', fontSize: 12, textAlign: 'center', padding: '20px 0' }}>
                        No annotations yet
                      </div>
                    ) : (
                      curAnnotations.map((ann, aIdx) => (
                        <div
                          key={ann.id}
                          onClick={() => centerOnAnnotation(ann, currentImageIndex)}
                          style={{
                            display: 'flex', gap: 8, alignItems: 'flex-start',
                            padding: '7px 8px', marginBottom: 6,
                            background: 'white', border: '1px solid #e2e8f0',
                            borderRadius: 8, cursor: 'pointer',
                            transition: 'box-shadow 0.15s, border-color 0.15s'
                          }}
                          onMouseEnter={e => { e.currentTarget.style.borderColor = '#3b82f6'; e.currentTarget.style.boxShadow = '0 2px 8px rgba(59,130,246,0.15)'; }}
                          onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = 'none'; }}
                        >
                          <div style={{
                            width: 22, height: 22, borderRadius: '50%',
                            background: '#1e40af', color: 'white',
                            fontSize: 11, fontWeight: 700,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0, marginTop: 1
                          }}>{aIdx + 1}</div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', lineHeight: 1.3 }}>
                              {ann.type === 'text' ? `"${ann.text}"` : ann.type.charAt(0).toUpperCase() + ann.type.slice(1)}
                            </div>
                            {ann.description && (
                              <div style={{
                                fontSize: 11, color: '#64748b', marginTop: 2,
                                overflow: 'hidden', display: '-webkit-box',
                                WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
                                lineHeight: 1.4
                              }}>
                                {ann.description}
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })()}

          <div ref={canvasWrapperRef} className="relative border-2 border-gray-300 rounded-lg" style={{ flex: 1, minWidth: 0 }}>
            <canvas ref={canvasRef} />

            {pendingAnnotation && (
              <div
                className="absolute z-20 animate-popup"
                style={{
                  left: Math.min(pendingAnnotation.popupX, 550),
                  top: pendingAnnotation.popupY,
                }}
              >
                <div className="bg-white rounded-lg shadow-xl border border-gray-200 p-3 w-72">
                  {pendingAnnotation.type === 'text' && (
                    <>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">
                        Display text
                      </label>
                      <input
                        ref={pendingInputRef}
                        type="text"
                        value={pendingText}
                        onChange={(e) => {
                          setPendingText(e.target.value);
                          if (pendingAnnotation.tempShape) {
                            pendingAnnotation.tempShape.set({ text: e.target.value || 'Text...' });
                            fabricCanvasRef.current?.renderAll();
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') confirmPendingAnnotation();
                          if (e.key === 'Escape') cancelPendingAnnotation();
                        }}
                        placeholder="Enter text to display..."
                        className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 mb-2"
                        autoFocus
                      />
                      <div className="flex gap-2 mb-2">
                        <div className="flex-1">
                          <label className="block text-xs text-gray-500 mb-0.5">Size</label>
                          <select
                            value={textFontSize}
                            onChange={(e) => {
                              const size = Number(e.target.value);
                              setTextFontSize(size);
                              if (pendingAnnotation.tempShape) {
                                pendingAnnotation.tempShape.set({ fontSize: size });
                                fabricCanvasRef.current?.renderAll();
                              }
                              setPendingAnnotation(prev => ({ ...prev, fontSize: size }));
                            }}
                            className="w-full px-1.5 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            {[12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 72].map(s => (
                              <option key={s} value={s}>{s}px</option>
                            ))}
                          </select>
                        </div>
                        <div className="flex-1">
                          <label className="block text-xs text-gray-500 mb-0.5">Color</label>
                          <div className="flex gap-1 items-center">
                            <input
                              type="color"
                              value={textColor}
                              onChange={(e) => {
                                setTextColor(e.target.value);
                                if (pendingAnnotation.tempShape) {
                                  pendingAnnotation.tempShape.set({ fill: e.target.value });
                                  fabricCanvasRef.current?.renderAll();
                                }
                                setPendingAnnotation(prev => ({ ...prev, color: e.target.value }));
                              }}
                              className="w-8 h-8 rounded border border-gray-300 cursor-pointer"
                            />
                            <span className="text-xs text-gray-500">{textColor}</span>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Description {pendingAnnotation.type !== 'text' && ''}
                  </label>
                  <input
                    ref={pendingAnnotation.type !== 'text' ? pendingInputRef : undefined}
                    type="text"
                    value={pendingDescription}
                    onChange={(e) => setPendingDescription(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') confirmPendingAnnotation();
                      if (e.key === 'Escape') cancelPendingAnnotation();
                    }}
                    placeholder="Describe this annotation..."
                    className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 mb-2"
                    autoFocus={pendingAnnotation.type !== 'text'}
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={cancelPendingAnnotation}
                      className="px-3 py-1 text-xs bg-gray-100 text-gray-600 rounded hover:bg-gray-200 transition"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={confirmPendingAnnotation}
                      className="px-3 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 transition"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              </div>
            )}

            {hoverTooltip.visible && hoverTooltip.text && (
              <div
                className="absolute z-10 pointer-events-none"
                style={{
                  left: hoverTooltip.x,
                  top: hoverTooltip.y,
                }}
              >
                <div className="animate-tooltip-in -translate-x-1/2 bg-gray-900 text-white text-xs px-3 py-1.5 rounded-lg shadow-lg whitespace-nowrap">
                  {hoverTooltip.text}
                  <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-l-transparent border-r-transparent border-t-gray-900" />
                </div>
              </div>
            )}
          </div>{/* end canvas */}
          </div>{/* end flex viewer row */}
        </div>{/* end image viewer card */}

        {images.length > 0 && (
          <div className="bg-white rounded-lg shadow-lg p-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">Annotations Summary</h2>
            <div className="space-y-4">
              {images.map((image, idx) => {
                const imageAnnotations = annotations[image.path] || [];
                const isCurrentImage = idx === currentImageIndex;
                return (
                  <div key={idx} className={`border-b pb-4 ${isCurrentImage ? 'bg-blue-50 -mx-2 px-2 py-2 rounded-lg' : ''}`}>
                    <h3 
                      className="font-semibold text-gray-700 mb-2 cursor-pointer hover:text-blue-600 hover:underline transition"
                      onClick={() => {
                        setCurrentImageIndex(idx);
                        imageViewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      {image.name}
                    </h3>
                    {imageAnnotations.length > 0 ? (
                      <div className="space-y-2">
                        {imageAnnotations.map((annotation, aIdx) => (
                          <div 
                            key={annotation.id} 
                            className="flex items-start gap-3 bg-white border border-gray-200 rounded-lg p-3 cursor-pointer hover:bg-blue-50 transition"
                            onClick={() => centerOnAnnotation(annotation, idx)}
                          >
                            <span className="flex-shrink-0 w-7 h-7 bg-blue-800 text-white rounded-full flex items-center justify-center text-xs font-bold">
                              {aIdx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium text-gray-700">
                                {annotation.type === 'text' ? `Text: "${annotation.text}"` : annotation.type}
                              </div>
                              {editingAnnotationId === annotation.id ? (
                                <div className="flex gap-2 mt-1">
                                  <input
                                    type="text"
                                    value={editingDescription}
                                    onChange={(e) => setEditingDescription(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && saveEditAnnotation()}
                                    placeholder="Enter description..."
                                    className="flex-1 px-2 py-1 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    autoFocus
                                  />
                                  <button
                                    onClick={saveEditAnnotation}
                                    className="px-2 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-700"
                                  >
                                    Save
                                  </button>
                                  <button
                                    onClick={() => { setEditingAnnotationId(null); setEditingDescription(''); }}
                                    className="px-2 py-1 bg-gray-300 text-gray-700 text-xs rounded hover:bg-gray-400"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <p className="text-sm text-gray-500 mt-0.5">
                                  {annotation.description || <span className="italic text-gray-300">No description</span>}
                                </p>
                              )}
                            </div>
                            {isCurrentImage && editingAnnotationId !== annotation.id && (
                              <div className="flex gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                                <button
                                  onClick={() => startEditAnnotation(annotation)}
                                  className="p-1.5 text-blue-600 hover:bg-blue-100 rounded transition"
                                  title="Edit description"
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  onClick={() => deleteAnnotationById(annotation.id)}
                                  className="p-1.5 text-red-600 hover:bg-red-100 rounded transition"
                                  title="Delete annotation"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-gray-400 text-sm">No annotations</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Settings Modal */}
        {showSettings && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md">
              <h2 className="text-2xl font-bold text-gray-800 mb-4">Settings</h2>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    PDF Export Path
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pdfExportPath}
                      onChange={(e) => setPdfExportPath(e.target.value)}
                      placeholder="Leave empty for default location"
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      onClick={async () => {
                        if (window.electron) {
                          const result = await window.electron.selectSaveLocation();
                          if (result) setPdfExportPath(result);
                        }
                      }}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
                    >
                      Browse
                    </button>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    PDF will only include images with annotations (compressed)
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Image Quality: {Math.round(jpegQuality * 100)}%
                  </label>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    step="5"
                    value={Math.round(jpegQuality * 100)}
                    onChange={(e) => setJpegQuality(Number(e.target.value) / 100)}
                    className="w-full"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Higher = better quality but larger files. 30–50% is a good balance.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Freehand Drawing Settings
                  </label>
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="block text-xs text-gray-500 mb-1">Color</label>
                      <input
                        type="color"
                        value={freehandColor}
                        onChange={(e) => setFreehandColor(e.target.value)}
                        className="w-full h-10 rounded border border-gray-300 cursor-pointer"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs text-gray-500 mb-1">Width: {freehandWidth}px</label>
                      <input
                        type="range"
                        min="1"
                        max="20"
                        value={freehandWidth}
                        onChange={(e) => setFreehandWidth(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-2 justify-end mt-6">
                <button
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
