import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';

interface EmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export function EmbedBuilderTab() {
  const [title, setTitle] = useState('Annonce importante');
  const [description, setDescription] = useState(
    'Bienvenue sur **Kaelis** ! Configurez vos modules, commandes et permissions directement depuis le dashboard web.',
  );
  const [color, setColor] = useState('#5865f2');
  const [footer, setFooter] = useState('Kaelis • Bot Discord Moderne FR');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [fields, setFields] = useState<EmbedField[]>([
    { name: 'Nouveautés', value: 'Toutes les commandes DraftBot + restrictions par rôle/salon', inline: true },
  ]);
  const [copied, setCopied] = useState(false);

  const jsonPayload = useMemo(() => {
    const embed: Record<string, unknown> = {
      title: title || undefined,
      description: description || undefined,
      color: Number.parseInt(color.replace('#', ''), 16) || 0x5865f2,
      fields: fields
        .filter((f) => f.name.trim() && f.value.trim())
        .map((f) => ({ name: f.name, value: f.value, inline: f.inline })),
    };
    if (footer.trim()) embed.footer = { text: footer.trim() };
    if (thumbnailUrl.trim()) embed.thumbnail = { url: thumbnailUrl.trim() };
    if (imageUrl.trim()) embed.image = { url: imageUrl.trim() };
    return JSON.stringify({ embeds: [embed] }, null, 2);
  }, [title, description, color, footer, thumbnailUrl, imageUrl, fields]);

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(jsonPayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard denial
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white">Constructeur d’Embeds</h2>
        <p className="text-sm text-slate-400 mt-1">
          Prévisualisez un message embed Discord et exportez son JSON ou utilisez <code>/embed creer</code> sur Discord.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Form */}
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-5 space-y-4">
          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-3">
              <label className="text-xs text-slate-400 block mb-1">Titre</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Couleur</label>
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-full rounded bg-[#181a20] border border-white/[0.10] cursor-pointer"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">URL Miniature (Thumbnail)</label>
              <input
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">URL Image</label>
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">Pied de page (Footer)</label>
            <input
              value={footer}
              onChange={(e) => setFooter(e.target.value)}
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-sm text-white"
            />
          </div>

          {/* Fields */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Champs ({fields.length}/25)</span>
              <button
                type="button"
                disabled={fields.length >= 25}
                onClick={() => setFields([...fields, { name: 'Titre champ', value: 'Contenu', inline: false }])}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs text-slate-200 cursor-pointer"
              >
                <Plus size={12} />
                Ajouter un champ
              </button>
            </div>

            {fields.map((f, idx) => (
              <div key={idx} className="rounded-xl border border-white/[0.07] bg-[#1c1e25] p-3 space-y-2">
                <div className="flex gap-2">
                  <input
                    value={f.name}
                    onChange={(e) =>
                      setFields(fields.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))
                    }
                    placeholder="Nom"
                    className="flex-1 rounded-lg bg-slate-950 border border-white/[0.10] px-2.5 py-1.5 text-xs text-white"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={f.inline}
                      onChange={(e) =>
                        setFields(
                          fields.map((item, i) => (i === idx ? { ...item, inline: e.target.checked } : item)),
                        )
                      }
                    />
                    Aligné
                  </label>
                  <button
                    type="button"
                    onClick={() => setFields(fields.filter((_, i) => i !== idx))}
                    className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <input
                  value={f.value}
                  onChange={(e) =>
                    setFields(fields.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                  }
                  placeholder="Valeur"
                  className="w-full rounded-lg bg-slate-950 border border-white/[0.10] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Preview + JSON */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/[0.07] bg-[#313338] p-6">
            <p className="text-xs text-slate-300 mb-3">Aperçu style Discord</p>
            <div className="rounded bg-[#2b2d31] p-4 border-l-4 space-y-2" style={{ borderLeftColor: color }}>
              <div className="flex justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  {title && <h4 className="font-bold text-white text-sm">{title}</h4>}
                  {description && <p className="text-sm text-slate-200 whitespace-pre-wrap">{description}</p>}
                </div>
                {thumbnailUrl && (
                  <img
                    src={thumbnailUrl}
                    alt="Miniature"
                    className="h-16 w-16 rounded object-cover shrink-0 bg-slate-800"
                  />
                )}
              </div>

              {fields.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                  {fields.map((f, idx) => (
                    <div key={idx} className={f.inline ? 'col-span-1' : 'sm:col-span-3'}>
                      <p className="text-xs font-semibold text-white">{f.name}</p>
                      <p className="text-xs text-slate-300">{f.value}</p>
                    </div>
                  ))}
                </div>
              )}

              {imageUrl && (
                <img src={imageUrl} alt="Image embed" className="rounded-lg max-h-56 w-full object-cover mt-2" />
              )}

              {footer && <p className="text-[11px] text-slate-400 pt-2">{footer}</p>}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Export JSON Discord</span>
              <button
                type="button"
                onClick={() => void handleCopyJson()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
              >
                {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                {copied ? 'Copié !' : 'Copier JSON'}
              </button>
            </div>
            <pre className="rounded-xl bg-slate-950 p-3 text-[11px] text-slate-300 overflow-x-auto max-h-56">
              {jsonPayload}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
