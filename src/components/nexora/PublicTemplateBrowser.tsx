import { useState } from 'react';
import { CATEGORY_TEMPLATES } from '../../categoryTemplates';
import { sortTemplatesByPriority } from '../../lib/nexoraTemplateCatalogue';
import type { BusinessTypeId } from '../../types';
import { TemplatePreviewModal } from '../TemplatePreviewModal';
import { NexoraTemplateLibrary } from './NexoraTemplateLibrary';
import { templateSignupPath } from '../PublicHomepage';

const templates = sortTemplatesByPriority(Object.values(CATEGORY_TEMPLATES));

export default function PublicTemplateBrowser() {
  const [preview, setPreview] = useState<BusinessTypeId | null>(null);
  const choose = (id: BusinessTypeId) => window.location.assign(templateSignupPath(id));
  return <>
    <NexoraTemplateLibrary templates={templates} onPreview={setPreview} onCustomize={choose} />
    {preview && <TemplatePreviewModal templateId={preview} onSelectPreview={setPreview}
      onClose={() => setPreview(null)} onChoose={() => choose(preview)} />}
  </>;
}
