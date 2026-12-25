import {
  React, config,
  addPhotos, loadPhotos, removePhoto, clearPhotos
} from './core.js?v=mobile1';

const { createElement: h, useState, useRef, useEffect, useMemo, useCallback } = React;

// Keep the existing local IndexedDB format and cap the saved image size.
async function resize(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return jpg || file;
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

function dispose(items) {
  for (const item of items) {
    URL.revokeObjectURL(item.url);
    item.texture?.dispose();
  }
}

export function usePhotos(renderer) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const generation = useRef(0);
  // A photo may finish saving while the 3D engine is arriving.
  const currentRenderer = useRef(renderer);
  currentRenderer.current = renderer;
  const placeholder = useMemo(() => {
    if (!renderer) return null;
    const texture = renderer.defaultPhoto();
    renderer.cropTexture(texture);
    return texture;
  }, [renderer]);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    const renderer = currentRenderer.current;
    try {
      const rows = await loadPhotos();
      const next = await Promise.all(rows.map(async row => {
        const texture = renderer ? await renderer.makeTexture(row.blob).catch(() => null) : null;
        if (texture) renderer.cropTexture(texture);
        return { id: row.id, url: URL.createObjectURL(row.blob), texture };
      }));
      if (current === generation.current) setItems(next);
      else dispose(next);
    } catch {
      setError('暂时无法读取本机照片，请重新加载。');
    }
  }, []);
  useEffect(() => {
    refresh();
    return () => {
      generation.current++;
      placeholder?.dispose();
    };
  }, [refresh, placeholder]);
  useEffect(() => () => dispose(items), [items]);
  const textures = useMemo(() => {
    const loaded = items.map(item => item.texture).filter(Boolean);
    return loaded.length ? loaded : [placeholder];
  }, [items, placeholder]);
  const urls = useMemo(() => items.map(item => item.url), [items]);
  return { items, urls, textures, refresh, error, setError };
}

export function PhotoPanel({ photos, flat }) {
  const { items, refresh, error, setError } = photos;
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const input = useRef(null);
  async function change(action) {
    setBusy(true);
    setError('');
    setConfirmClear(false);
    try {
      await action();
      await refresh();
    } catch {
      setError('操作失败，请检查浏览器的存储空间后重试。');
    } finally {
      setBusy(false);
    }
  }
  function select(event) {
    const files = Array.from(event.target.files).filter(file => file.type.startsWith('image/'));
    event.target.value = '';
    if (files.length) change(async () => {
      const rows = [];
      for (const file of files) rows.push({ name: file.name, blob: await resize(file) });
      await addPhotos(rows);
    });
  }
  return h('section', { className: 'photos', id: 'photos', 'aria-label': '照片' },
    h('h2', null, '照片'),
    h('p', null, '照片仅保存在本机浏览器。', flat ? '最多展示前 12 张。' : '树上的 ' + config.counts.ornaments + ' 个相框会循环展示。'),
    h('div', { className: 'actions' },
      h('input', { hidden: true, type: 'file', multiple: true, accept: 'image/*', ref: input, onChange: select }),
      h('button', { disabled: busy, onClick: () => input.current.click() }, busy ? '处理中…' : '＋ 添加照片（可多选）'),
      items.length > 0 && h('button', {
        className: 'remove', disabled: busy, onClick: () => setConfirmClear(!confirmClear)
      }, confirmClear ? '取消' : '清空')
    ),
    confirmClear && h('button', { className: 'remove', onClick: () => change(clearPhotos) },
      '确认移除全部 ' + items.length + ' 张照片'),
    error && h('p', { role: 'alert' }, error),
    items.length ? h('div', { className: 'grid' }, items.map((item, index) =>
      h('div', { key: item.id },
        h('img', { src: item.url, alt: '' }),
        h('button', {
          disabled: busy, 'aria-label': '移除第 ' + (index + 1) + ' 张照片',
          onClick: () => change(() => removePhoto(item.id))
        }, '×')
      )
    )) : h('p', null, '还没有照片。'),
    h('p', { className: 'song' }, '背景音乐《雪色的再会》')
  );
}
