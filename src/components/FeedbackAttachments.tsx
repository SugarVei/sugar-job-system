// Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432
import { useRef, useState, type DragEvent } from 'react';
import { Check, Upload, X } from 'lucide-react';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 3 * 1024 * 1024;

export interface FeedbackImage {
  name: string;
  size: number;
  contentType: string;
  dataUrl: string;
}

function readImage(file: File, onProgress: (loaded: number) => void): Promise<FeedbackImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = event => onProgress(event.loaded);
    reader.onerror = () => reject(new Error('图片读取失败，请重新选择。'));
    reader.onload = () => resolve({ name: file.name, size: file.size, contentType: file.type, dataUrl: String(reader.result) });
    reader.readAsDataURL(file);
  });
}

interface Props {
  images: FeedbackImage[];
  onChange: (images: FeedbackImage[]) => void;
  onReading: (reading: boolean) => void;
  isReading: boolean;
  disabled: boolean;
}

export default function FeedbackAttachments({ images, onChange, onReading, isReading, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const reading = useRef(false);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  async function addFiles(files: File[]) {
    if (disabled || reading.current || !files.length) return;
    setError('');
    const newBytes = files.reduce((total, file) => total + file.size, 0);
    if (files.some(file => !IMAGE_TYPES.includes(file.type) || !file.size)) {
      setError('请选择有效的 PNG、JPG 或 WebP 图片。');
      return;
    }
    if (files.length + images.length > 3 || newBytes + images.reduce((sum, image) => sum + image.size, 0) > MAX_BYTES) {
      setError('最多可添加 3 张图片，合计请控制在 3 MiB 内。');
      return;
    }
    reading.current = true;
    onReading(true);
    setProgress(0);
    try {
      const bytes = files.map(() => 0);
      const next = await Promise.all(files.map((file, i) => readImage(file, count => {
        bytes[i] = count;
        setProgress(bytes.reduce((sum, n) => sum + n, 0) / newBytes);
      })));
      onChange([...images, ...next]);
      setProgress(1);
    } catch {
      setError('暂时无法读取图片，请重新选择。');
      setProgress(null);
    } finally {
      reading.current = false;
      onReading(false);
    }
  }

  function dragOver(event: DragEvent) {
    event.preventDefault();
    event.dataTransfer.dropEffect = disabled || reading.current ? 'none' : 'copy';
  }

  return <div className="feedback-attachments">
    <span className="feedback-field-title">截图 <small>选填</small></span>
    <input type="file" ref={input} multiple hidden accept={IMAGE_TYPES.join(',')} onChange={event => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      void addFiles(files);
    }}/>
    <button type="button" className="feedback-drop" data-dragging={dragging} disabled={disabled || isReading}
      onClick={() => input.current?.click()} onDragOver={dragOver}
      onDragEnter={event => { event.preventDefault(); dragDepth.current++; setDragging(true); }}
      onDragLeave={event => { event.preventDefault(); if (--dragDepth.current <= 0) setDragging(false); }}
      onDrop={event => { event.preventDefault(); dragDepth.current = 0; setDragging(false); void addFiles(Array.from(event.dataTransfer.files)); }}>
      <span className="feedback-upload-symbol" aria-hidden="true">
        {progress === null || (!images.length && !isReading) ? <Upload size={20}/> : <>
          <svg viewBox="0 0 40 40" className="feedback-ring"><circle cx="20" cy="20" r="17" pathLength="1" style={{ strokeDashoffset: 1 - progress }}/></svg>
          {progress >= 1 ? <Check size={17}/> : <Upload size={16}/>}
        </>}
      </span>
      <span><strong>{dragging ? '松开以添加图片' : '选择或拖入图片'}</strong><small>PNG、JPG、WebP · 最多 3 张，合计 3 MiB</small></span>
    </button>
    {!!images.length && <ul className="feedback-previews" aria-label="已添加的图片">
      {images.map((image, index) => <li key={index + ':' + image.name}>
        <img src={image.dataUrl} alt={image.name}/><button type="button" disabled={disabled || isReading} aria-label={'移除 ' + image.name}
          onClick={() => { onChange(images.filter((_, i) => i !== index)); setError(''); }}><X size={12}/></button>
      </li>)}
    </ul>}
    <span className="sr-only" role="status">{isReading ? '正在读取图片' : '已添加 ' + images.length + ' 张图片'}</span>
    {error && <p className="feedback-error" role="alert">{error}</p>}
  </div>;
}
