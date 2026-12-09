'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { AttachmentUploader, Button, type UploadedFile } from '@point/ui';

import { uploadAttachment } from '../../../../lib/attachments/upload-attachment';

// The uploader of the catalogue with the real upload function (add-attachments-upload task 7.7 · AD-QA-01 ·
// AD-FORM-16): the demos of the `buttons-and-forms` section upload to a fake that never leaves the page; this one
// sends the file to `POST /api/v1/attachments` as the staff app will (the catalogue-only page — a production build
// answers 404 before this renders). It is the page's own section, outside `main > section`, because the sections
// of `main` are the 14 of the manifest. The texts are the catalogue's existing ones: the photo label, Save.
export function UploadApiDemo() {
  const t = useTranslations('devui.upload');
  const titleId = useId();
  const [files, setFiles] = useState<readonly UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <section
      id="upload-api"
      aria-labelledby={titleId}
      data-testid="upload-api"
      className="border-t border-border px-4 py-6"
    >
      <h2 id={titleId} className="mb-4 text-xl font-bold">
        {t('photo')}
      </h2>
      <form className="flex flex-col gap-3" onSubmit={(event) => event.preventDefault()}>
        <AttachmentUploader
          aria-labelledby={titleId}
          purpose="image"
          maxMb={10}
          upload={(file, onProgress) => uploadAttachment(file, 'image', onProgress)}
          value={files}
          onChange={setFiles}
          onBusyChange={setBusy}
        />
        <div>
          <Button type="submit" variant="primary" disabled={busy}>
            {t('save')}
          </Button>
        </div>
      </form>
    </section>
  );
}
