/** The form for the CVs' categories: their names, icons and the page of the site their CVs link to, new ones, and the ones to delete. */
import { useState } from 'react';
import { deleteCategory, saveCategory, type Category, type CvDocument } from '../cv/api.ts';
import { useWorkspace } from '../workspace.tsx';
import { FormModal } from './CvDetails.tsx';
import { IconPicker } from './IconPicker.tsx';
import { TagIcon } from './TagIcon.tsx';

/** One in the form. Those not saved yet have no id. */
type Draft = Omit<Category, 'id'> & { key: string; id?: string };

export function CategoriesForm({ categories, documents, onSaved, onClose }: { categories: Category[]; documents: CvDocument[]; onSaved: () => void; onClose: () => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => categories.map((category) => ({ ...category, key: category.id })));
  const { schema } = useWorkspace();
  // One that's saved is there even when the site doesn't have its page.
  const pages = [...new Set([...(schema?.roles ?? []).map((role) => role.id), ...categories.flatMap(({ siteRole }) => siteRole ?? [])])];
  const [picking, setPicking] = useState<string | null>(null);
  const gone = categories.filter((category) => !drafts.some((draft) => draft.id === category.id));
  const left = documents.filter((cv) => gone.some((category) => category.id === cv.categoryId)).length;
  const change = (key: string, part: Partial<Draft>) => setDrafts(drafts.map((draft) => (draft.key === key ? { ...draft, ...part } : draft)));
  return (
    <FormModal
      title="Categories"
      action="Save"
      onClose={onClose}
      onSave={async () => {
        try {
          // The deleted ones first, so a new one can take their name.
          for (const { id } of gone) await deleteCategory(id);
          for (const { id, name, icon, siteRole } of drafts) {
            const was = categories.find((category) => category.id === id);
            if (!was || was.name !== name.trim() || was.icon !== icon || was.siteRole !== siteRole) await saveCategory({ id, name: name.trim(), icon, siteRole });
          }
        } finally {
          // After a failure too: the changes before it were saved.
          onSaved();
        }
      }}
    >
      <p>The kinds of job a CV can be for. A CV shows the icon of its category, and its portfolio links open the page you pick here. The ones already sent keep the links they had.</p>
      <ul className="cv-categories">
        {drafts.map((draft) => (
          <li key={draft.key}>
            <div className="row">
              <button type="button" className={`list-icon${picking === draft.key ? ' on' : ''}`} aria-expanded={picking === draft.key} aria-label={`Change the icon of ${draft.name || 'the new category'}`} title="Change the icon" onClick={() => setPicking(picking === draft.key ? null : draft.key)}>
                <TagIcon icon={draft.icon} />
              </button>
              <input autoFocus={!draft.id} aria-label="Name" value={draft.name} onChange={(event) => change(draft.key, { name: event.target.value })} required maxLength={40} placeholder="Name" />
              <select aria-label={`Page ${draft.name || 'the new category'} links to`} title="The page of the site its CVs link to" value={draft.siteRole ?? ''} onChange={(event) => change(draft.key, { siteRole: event.target.value || null })}>
                <option value="">Home page</option>
                {pages.map((page) => (
                  <option key={page} value={page}>
                    /{page}/
                  </option>
                ))}
              </select>
              <button type="button" className="ghost danger" aria-label={`Delete ${draft.name || 'the new category'}`} onClick={() => setDrafts(drafts.filter((other) => other !== draft))}>
                Delete
              </button>
            </div>
            {picking === draft.key && (
              // Enter in its search would save the form.
              <div onKeyDown={(event) => event.key === 'Enter' && event.target instanceof HTMLInputElement && event.preventDefault()}>
                <IconPicker
                  value={draft.icon}
                  onPick={(icon) => {
                    change(draft.key, { icon });
                    setPicking(null);
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setDrafts([...drafts, { key: crypto.randomUUID(), name: '', icon: 'briefcase', siteRole: null }])}>
        + New category
      </button>
      {left > 0 && (
        <p className="hint">
          {left} {left === 1 ? 'CV is' : 'CVs are'} in a category you deleted here. {left === 1 ? 'It stays' : 'They stay'} in the library, without a category.
        </p>
      )}
    </FormModal>
  );
}
