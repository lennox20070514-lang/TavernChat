import clsx from 'clsx'
import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useAppStore } from '../../services/store.ts'
import { IconUpload } from './icons.tsx'
import styles from './LocalCardDropzone.module.css'

type Props = {
  compact?: boolean
  onImported?: (summary: string[]) => void
}

export const LocalCardDropzone = ({ compact, onImported }: Props) => {
  const importFiles = useAppStore((s) => s.importFiles)
  const [importing, setImporting] = useState(false)

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      if (acceptedFiles.length === 0) return
      setImporting(true)
      try {
        const res = await importFiles(acceptedFiles)
        onImported?.(res)
      } finally {
        setImporting(false)
      }
    },
    [importFiles, onImported]
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (files) => void onDrop(files),
    multiple: true,
    accept: {
      'image/png': ['.png'],
      'image/webp': ['.webp'],
      'application/json': ['.json', '.lorebook'],
      'application/zip': ['.zip', '.charx', '.card'],
      'text/plain': ['.jsonl', '.txt', '.md'],
      'text/markdown': ['.md'],
    },
  })

  return (
    <div
      {...getRootProps()}
      className={clsx(
        styles.zone,
        compact && styles.zoneCompact,
        isDragActive && styles.zoneActive,
        importing && styles.zoneBusy
      )}
    >
      <input {...getInputProps()} />
      <span className={styles.iconWrap}>
        <IconUpload size={compact ? 16 : 20} />
      </span>
      <div className={styles.copy}>
        <div className={styles.title}>
          {importing
            ? '正在导入…'
            : isDragActive
              ? '松手导入卡牌'
              : '拖拽或点击导入本地卡牌'}
        </div>
        <div className={styles.formats}>PNG · WebP · CHARX · ZIP · JSON · JSONL · MD</div>
      </div>
    </div>
  )
}
