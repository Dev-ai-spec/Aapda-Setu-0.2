import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';

interface BlueprintPreset {
  id: string;
  name: string;
  description: string;
  svg: string;
}

const BLUEPRINTS: BlueprintPreset[] = [
  {
    id: 'seismic',
    name: 'National Hazard & Seismic Zones',
    description: 'Layered schematic of India seismic belts, monsoon corridors, and command hubs.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 620" width="920" height="620">
  <g id="layer-backdrop" data-label="Background Grid">
    <rect width="920" height="620" fill="#0B111A" />
    <path d="M0 100 H920 M0 200 H920 M0 300 H920 M0 400 H920 M0 500 H920 M150 0 V620 M300 0 V620 M450 0 V620 M600 0 V620 M750 0 V620" stroke="#1E293B" stroke-width="1" />
  </g>
  <g id="layer-landmass" data-label="India Subcontinent">
    <polygon points="355,95 405,78 440,122 465,168 538,205 612,218 672,190 718,225 692,265 615,270 578,318 525,358 470,418 425,495 398,538 368,492 332,418 292,350 245,305 222,258 278,242 308,195 322,145" fill="#172334" stroke="#3B82F6" stroke-width="2" />
  </g>
  <g id="layer-zones" data-label="Seismic Zone IV–V Belts">
    <ellipse cx="425" cy="145" rx="76" ry="30" fill="#EF4444" fill-opacity="0.22" stroke="#EF4444" stroke-width="2" stroke-dasharray="6 4" />
    <ellipse cx="645" cy="232" rx="68" ry="34" fill="#EF4444" fill-opacity="0.28" stroke="#EF4444" stroke-width="2" />
    <ellipse cx="272" cy="272" rx="44" ry="28" fill="#F59E0B" fill-opacity="0.24" stroke="#F59E0B" stroke-width="2" />
  </g>
  <g id="layer-corridors" data-label="Cyclone & Flood Corridors">
    <path d="M560 355 Q600 410 532 465" fill="none" stroke="#38BDF8" stroke-width="3" stroke-dasharray="8 4" />
    <path d="M445 208 Q520 225 600 226" fill="none" stroke="#22D3EE" stroke-width="3" />
    <path d="M295 370 Q268 420 290 480" fill="none" stroke="#38BDF8" stroke-width="2.5" stroke-dasharray="6 5" />
  </g>
  <g id="layer-hubs" data-label="NDRF Command Hubs">
    <circle cx="385" cy="195" r="7" fill="#F59E0B" stroke="#FFFFFF" stroke-width="1.5" />
    <circle cx="520" cy="312" r="7" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.5" />
    <circle cx="628" cy="236" r="7" fill="#EF4444" stroke="#FFFFFF" stroke-width="1.5" />
    <circle cx="332" cy="368" r="7" fill="#38BDF8" stroke="#FFFFFF" stroke-width="1.5" />
  </g>
  <g id="layer-labels" data-label="Blueprint Annotations">
    <text x="36" y="48" fill="#F8FAFC" font-family="sans-serif" font-size="22" font-weight="700">INDIA HAZARD &amp; SEISMIC ZONES</text>
    <text x="36" y="72" fill="#94A3B8" font-family="monospace" font-size="12">SCHEMATIC REF · NDMA PLANNING LAYER</text>
    <text x="415" y="106" fill="#FCA5A5" font-family="monospace" font-size="11">HIMALAYAN ZONE V</text>
    <text x="605" y="190" fill="#FCA5A5" font-family="monospace" font-size="11">NE SEISMIC BELT</text>
    <text x="172" y="242" fill="#FCD34D" font-family="monospace" font-size="11">KUTCH ZONE V</text>
    <text x="580" y="405" fill="#7DD3FC" font-family="monospace" font-size="11">BAY OF BENGAL TRACK</text>
    <text x="462" y="198" fill="#E2E8F0" font-family="monospace" font-size="11">DELHI NCR HUB</text>
    <text x="536" y="316" fill="#BBF7D0" font-family="monospace" font-size="11">ODISHA NDRF</text>
  </g>
</svg>`,
  },
  {
    id: 'flood',
    name: 'River Basin Flood Evacuation',
    description: 'Cross-sector schematic of embankment breach zones, safe routes, and relief camps.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 620" width="920" height="620">
  <g id="layer-backdrop" data-label="Canvas Backdrop">
    <rect width="920" height="620" fill="#0B111A" />
    <rect x="24" y="24" width="872" height="572" fill="#0F172A" stroke="#1E293B" stroke-width="1.5" />
  </g>
  <g id="layer-river" data-label="River Channel & Floodplain">
    <path d="M24 275 Q210 215 410 300 T896 260 L896 365 Q680 420 440 385 T24 375 Z" fill="#0C4A6E" fill-opacity="0.65" stroke="#38BDF8" stroke-width="2" />
    <path d="M24 315 Q220 265 420 338 T896 305" fill="none" stroke="#7DD3FC" stroke-width="2" stroke-dasharray="10 6" />
  </g>
  <g id="layer-breach" data-label="Inundation Buffer Zones">
    <ellipse cx="365" cy="340" rx="110" ry="62" fill="#EF4444" fill-opacity="0.2" stroke="#EF4444" stroke-width="2" stroke-dasharray="5 5" />
    <ellipse cx="640" cy="295" rx="95" ry="50" fill="#F59E0B" fill-opacity="0.2" stroke="#F59E0B" stroke-width="2" />
  </g>
  <g id="layer-routes" data-label="Evacuation Corridors">
    <path d="M365 290 L315 160 L215 145" fill="none" stroke="#22C55E" stroke-width="3.5" />
    <path d="M405 385 L495 495 L615 495" fill="none" stroke="#22C55E" stroke-width="3.5" />
    <path d="M640 250 L690 155" fill="none" stroke="#22C55E" stroke-width="3" stroke-dasharray="8 4" />
  </g>
  <g id="layer-camps" data-label="Relief Camps & Staging">
    <rect x="172" y="122" width="46" height="40" fill="#15803D" stroke="#BBF7D0" stroke-width="2" />
    <rect x="615" y="472" width="46" height="40" fill="#15803D" stroke="#BBF7D0" stroke-width="2" />
    <circle cx="695" cy="145" r="20" fill="#1D4ED8" stroke="#BFDBFE" stroke-width="2" />
  </g>
  <g id="layer-labels" data-label="Blueprint Annotations">
    <text x="46" y="68" fill="#F8FAFC" font-family="sans-serif" font-size="22" font-weight="700">RIVER BASIN EVACUATION SCHEMATIC</text>
    <text x="46" y="92" fill="#94A3B8" font-family="monospace" font-size="12">HIGH-GROUND ROUTE &amp; SHELTER ALLOCATION</text>
    <text x="148" y="182" fill="#BBF7D0" font-family="monospace" font-size="12">CAMP A · NORTH RIDGE</text>
    <text x="580" y="534" fill="#BBF7D0" font-family="monospace" font-size="12">CAMP B · STADIUM GROUND</text>
    <text x="650" y="114" fill="#BFDBFE" font-family="monospace" font-size="12">HELIPAD / BOAT BASE</text>
    <text x="295" y="348" fill="#FCA5A5" font-family="monospace" font-size="12">EMBANKMENT BREACH</text>
    <text x="572" y="302" fill="#FCD34D" font-family="monospace" font-size="12">STAGE-2 FLOOD WATCH</text>
  </g>
</svg>`,
  },
  {
    id: 'cyclone',
    name: 'Cyclone Command & NDRF Diagram',
    description: 'Coastal landfall cone, storm surge sectors, and staged battalion dispatch ring.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 620" width="920" height="620">
  <g id="layer-backdrop" data-label="Chart Backdrop">
    <rect width="920" height="620" fill="#0B111A" />
    <circle cx="460" cy="315" r="220" fill="none" stroke="#1E293B" stroke-width="1" stroke-dasharray="4 6" />
    <circle cx="460" cy="315" r="140" fill="none" stroke="#1E293B" stroke-width="1" />
  </g>
  <g id="layer-coast" data-label="Eastern Coastline">
    <path d="M0 0 H455 L410 140 L370 250 L315 390 L245 535 L205 620 H0 Z" fill="#172334" stroke="#475569" stroke-width="2" />
  </g>
  <g id="layer-cone" data-label="Forecast Landfall Cone">
    <polygon points="735,445 365,205 305,365" fill="#F59E0B" fill-opacity="0.18" stroke="#F59E0B" stroke-width="2" stroke-dasharray="7 4" />
    <line x1="735" y1="445" x2="345" y2="290" stroke="#EF4444" stroke-width="3" />
  </g>
  <g id="layer-eye" data-label="Storm Eye & Surge Ring">
    <circle cx="735" cy="445" r="38" fill="#EF4444" fill-opacity="0.28" stroke="#EF4444" stroke-width="2.5" />
    <circle cx="735" cy="445" r="10" fill="#0B111A" stroke="#FFFFFF" stroke-width="2" />
    <circle cx="345" cy="290" r="14" fill="#F59E0B" stroke="#FFFFFF" stroke-width="2" />
  </g>
  <g id="layer-units" data-label="NDRF Deployment Arc">
    <rect x="200" y="215" width="24" height="24" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.5" />
    <rect x="175" y="340" width="24" height="24" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.5" />
    <rect x="255" y="130" width="24" height="24" fill="#38BDF8" stroke="#FFFFFF" stroke-width="1.5" />
  </g>
  <g id="layer-labels" data-label="Command Labels">
    <text x="36" y="48" fill="#F8FAFC" font-family="sans-serif" font-size="22" font-weight="700">CYCLONE LANDFALL COMMAND DIAGRAM</text>
    <text x="36" y="72" fill="#94A3B8" font-family="monospace" font-size="12">BAY OF BENGAL · PROJECTED 24H TRACK</text>
    <text x="665" y="508" fill="#FCA5A5" font-family="monospace" font-size="12">EYE · 145 KM/H</text>
    <text x="362" y="268" fill="#FCD34D" font-family="monospace" font-size="12">LANDFALL SECTOR</text>
    <text x="108" y="232" fill="#BBF7D0" font-family="monospace" font-size="12">3RD BN</text>
    <text x="86" y="357" fill="#BBF7D0" font-family="monospace" font-size="12">10TH BN</text>
    <text x="170" y="146" fill="#7DD3FC" font-family="monospace" font-size="12">RESERVE</text>
  </g>
</svg>`,
  },
];

interface LayerMeta {
  index: number;
  id: string;
  label: string;
  visible: boolean;
  accentColor: string;
}

interface TextNodeMeta {
  index: number;
  content: string;
}

function sanitizeSvg(raw: string): string {
  return DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_ATTR: ['data-label', 'font-family', 'font-size', 'font-weight', 'stroke-dasharray', 'fill-opacity'],
  });
}

function parseSvgState(markup: string): {
  layers: LayerMeta[];
  texts: TextNodeMeta[];
  cleanMarkup: string;
} {
  const cleanMarkup = sanitizeSvg(markup);
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleanMarkup, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return { layers: [], texts: [], cleanMarkup };

  const groupNodes = Array.from(svg.children).filter((el) => el.tagName.toLowerCase() === 'g');
  const layers: LayerMeta[] = groupNodes.map((g, idx) => {
    const firstShape = g.querySelector('path, circle, ellipse, rect, polygon, line');
    const fill = firstShape?.getAttribute('fill');
    const stroke = firstShape?.getAttribute('stroke');
    const color =
      stroke && stroke !== 'none'
        ? stroke
        : fill && fill !== 'none'
          ? fill
          : '#F59E0B';
    return {
      index: idx,
      id: g.getAttribute('id') || `layer-${idx + 1}`,
      label: g.getAttribute('data-label') || g.getAttribute('id') || `Layer ${idx + 1}`,
      visible: g.getAttribute('display') !== 'none',
      accentColor: color.startsWith('#') ? color : '#F59E0B',
    };
  });

  const textNodes = Array.from(svg.querySelectorAll('text'));
  const texts: TextNodeMeta[] = textNodes.map((t, idx) => ({
    index: idx,
    content: t.textContent || '',
  }));

  return { layers, texts, cleanMarkup };
}

function mutateSvgDoc(
  markup: string,
  mutator: (svg: SVGSVGElement, doc: Document) => void
): string {
  const clean = sanitizeSvg(markup);
  const parser = new DOMParser();
  const doc = parser.parseFromString(clean, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return clean;
  mutator(svg as SVGSVGElement, doc);
  return sanitizeSvg(new XMLSerializer().serializeToString(svg));
}

export default function SvgStudioView() {
  const [presetId, setPresetId] = useState(BLUEPRINTS[0].id);
  const [svgMarkup, setSvgMarkup] = useState(BLUEPRINTS[0].svg);
  const [selectedLayerIndex, setSelectedLayerIndex] = useState(2);
  const [newNoteText, setNewNoteText] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => parseSvgState(svgMarkup), [svgMarkup]);

  // Render sanitized SVG via DOMParser/importNode instead of raw innerHTML string assignment
  useEffect(() => {
    const host = previewContainerRef.current;
    if (!host) return;
    host.replaceChildren();
    const doc = new DOMParser().parseFromString(parsed.cleanMarkup, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (svgEl) {
      svgEl.setAttribute('class', 'w-full h-full max-h-[68vh]');
      host.appendChild(document.importNode(svgEl, true));
    }
  }, [parsed.cleanMarkup]);

  const handleLoadPreset = useCallback((id: string) => {
    const found = BLUEPRINTS.find((b) => b.id === id);
    if (!found) return;
    setPresetId(id);
    setSvgMarkup(found.svg);
    setSelectedLayerIndex(Math.min(2, parseSvgState(found.svg).layers.length - 1));
    setUploadError(null);
  }, []);

  const handleToggleLayer = (idx: number) => {
    setSvgMarkup((prev) =>
      mutateSvgDoc(prev, (svg) => {
        const groups = Array.from(svg.children).filter((el) => el.tagName.toLowerCase() === 'g');
        const target = groups[idx];
        if (!target) return;
        if (target.getAttribute('display') === 'none') {
          target.removeAttribute('display');
        } else {
          target.setAttribute('display', 'none');
        }
      })
    );
  };

  const handleMoveLayer = (idx: number, direction: -1 | 1) => {
    setSvgMarkup((prev) =>
      mutateSvgDoc(prev, (svg) => {
        const groups = Array.from(svg.children).filter((el) => el.tagName.toLowerCase() === 'g');
        const nextIdx = idx + direction;
        if (nextIdx < 0 || nextIdx >= groups.length) return;
        const target = groups[idx];
        const sibling = groups[nextIdx];
        if (direction === -1) {
          svg.insertBefore(target, sibling);
        } else {
          svg.insertBefore(sibling, target);
        }
      })
    );
    setSelectedLayerIndex(idx + direction);
  };

  const handleRecolorLayer = (idx: number, color: string) => {
    setSvgMarkup((prev) =>
      mutateSvgDoc(prev, (svg) => {
        const groups = Array.from(svg.children).filter((el) => el.tagName.toLowerCase() === 'g');
        const target = groups[idx];
        if (!target) return;
        target.querySelectorAll('path, circle, ellipse, rect, polygon, line').forEach((node) => {
          if (node.getAttribute('stroke') && node.getAttribute('stroke') !== 'none') {
            node.setAttribute('stroke', color);
          }
          if (node.getAttribute('fill') && node.getAttribute('fill') !== 'none') {
            node.setAttribute('fill', color);
          }
        });
      })
    );
  };

  const handleUpdateText = (textIdx: number, value: string) => {
    setSvgMarkup((prev) =>
      mutateSvgDoc(prev, (svg) => {
        const texts = Array.from(svg.querySelectorAll('text'));
        if (texts[textIdx]) {
          texts[textIdx].textContent = value;
        }
      })
    );
  };

  const handleAddAnnotation = () => {
    const cleanText = newNoteText.trim().slice(0, 80);
    if (!cleanText) return;
    setSvgMarkup((prev) =>
      mutateSvgDoc(prev, (svg, doc) => {
        let labelLayer = Array.from(svg.children).find(
          (el) => el.tagName.toLowerCase() === 'g' && el.getAttribute('id') === 'layer-labels'
        );
        if (!labelLayer) {
          labelLayer = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
          labelLayer.setAttribute('id', 'layer-labels');
          labelLayer.setAttribute('data-label', 'Annotations');
          svg.appendChild(labelLayer);
        }
        const textEl = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        const count = svg.querySelectorAll('text').length;
        textEl.setAttribute('x', '42');
        textEl.setAttribute('y', String(Math.min(585, 520 + (count % 4) * 18)));
        textEl.setAttribute('fill', '#FCD34D');
        textEl.setAttribute('font-family', 'monospace');
        textEl.setAttribute('font-size', '12');
        textEl.textContent = cleanText;
        labelLayer.appendChild(textEl);
      })
    );
    setNewNoteText('');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    if (!file.name.toLowerCase().endsWith('.svg')) {
      setUploadError('Please select a valid .svg file.');
      return;
    }
    const text = await file.text();
    const cleaned = sanitizeSvg(text);
    if (!cleaned.includes('<svg')) {
      setUploadError('Could not parse SVG markup safely.');
      return;
    }
    setPresetId('custom');
    setSvgMarkup(cleaned);
    setSelectedLayerIndex(0);
    e.target.value = '';
  };

  const handleExportSvg = () => {
    const blob = new Blob([parsed.cleanMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aapdasetu-${presetId}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeLayer = parsed.layers[selectedLayerIndex];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0B0B0E] text-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#111114] px-6 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display text-sm font-semibold text-white">Blueprints</span>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="SVG blueprints">
            {BLUEPRINTS.map((bp) => (
              <button
                key={bp.id}
                type="button"
                onClick={() => handleLoadPreset(bp.id)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  presetId === bp.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {bp.name}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".svg,image/svg+xml"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import SVG
          </button>
          <button
            type="button"
            onClick={() =>
              handleLoadPreset(presetId === 'custom' ? BLUEPRINTS[0].id : presetId)
            }
            className="flex items-center gap-1.5 border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleExportSvg}
            className="flex items-center gap-1.5 bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            <Download className="h-3.5 w-3.5" />
            Export .svg
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="border-b border-red-500/40 bg-red-950/40 px-6 py-2 text-xs text-red-200">
          {uploadError}
        </div>
      )}

      {/* Workspace Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_1fr_290px]">
        {/* Left: Layers */}
        <aside className="overflow-y-auto border-b border-white/[0.07] bg-[#111114] p-4 lg:border-b-0 lg:border-r">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-400">
              SVG Layers ({parsed.layers.length})
            </h2>
          </div>
          {parsed.layers.length === 0 ? (
            <p className="text-xs text-slate-500">
              No grouped &lt;g&gt; layers detected in this SVG file.
            </p>
          ) : (
            <div className="space-y-1.5">
              {parsed.layers.map((layer) => {
                const active = layer.index === selectedLayerIndex;
                return (
                  <div
                    key={`${layer.id}-${layer.index}`}
                    onClick={() => setSelectedLayerIndex(layer.index)}
                    className={`flex cursor-pointer items-center justify-between gap-2 border px-2.5 py-2 text-xs transition-colors ${
                      active
                        ? 'border-amber-500/70 bg-slate-800/90 text-white'
                        : 'border-white/[0.07] bg-[#15151A] text-[#C4C4CE] hover:border-white/[0.14]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0"
                        style={{ backgroundColor: layer.accentColor }}
                      />
                      <span className="truncate">{layer.label}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveLayer(layer.index, -1);
                        }}
                        disabled={layer.index === 0}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        title="Move layer back"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveLayer(layer.index, 1);
                        }}
                        disabled={layer.index === parsed.layers.length - 1}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        title="Move layer forward"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleLayer(layer.index);
                        }}
                        className="p-1 text-slate-400 hover:text-white"
                        title={layer.visible ? 'Hide layer' : 'Show layer'}
                      >
                        {layer.visible ? (
                          <Eye className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-slate-600" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeLayer && (
            <div className="mt-5 border-t border-slate-800 pt-4">
              <div className="text-xs font-medium text-slate-300">Restyle Layer Color</div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="color"
                  value={activeLayer.accentColor}
                  onChange={(e) => handleRecolorLayer(activeLayer.index, e.target.value)}
                  className="h-8 w-12 cursor-pointer border border-slate-700 bg-transparent"
                  aria-label="Pick layer accent color"
                />
                <span className="font-mono text-xs text-slate-400">{activeLayer.accentColor}</span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {['#EF4444', '#F59E0B', '#38BDF8', '#22C55E', '#A78BFA', '#E2E8F0'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleRecolorLayer(activeLayer.index, c)}
                    className="h-5 w-5 border border-slate-700"
                    style={{ backgroundColor: c }}
                    title={`Set color ${c}`}
                  />
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Center: Live Canvas */}
        <main className="flex min-h-[380px] flex-col items-center justify-center overflow-auto bg-[#0B0B0E] p-6">
          <div
            ref={previewContainerRef}
            className="flex h-full w-full max-w-4xl items-center justify-center rounded-xl border border-white/[0.08] bg-[#111114] p-3 shadow-2xl"
          />
          <p className="mt-3 text-xs text-slate-500">
            All imported and built-in SVGs are sanitized in-browser with DOMPurify before rendering.
          </p>
        </main>

        {/* Right: Editable Text Labels */}
        <aside className="overflow-y-auto border-t border-white/[0.07] bg-[#111114] p-4 lg:border-l lg:border-t-0">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-400">
            Text Elements ({parsed.texts.length})
          </h2>
          <div className="mt-3 space-y-2">
            {parsed.texts.map((t) => (
              <input
                key={t.index}
                type="text"
                value={t.content}
                onChange={(e) => handleUpdateText(t.index, e.target.value)}
                className="w-full rounded-lg border border-white/[0.08] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#4C68C9] focus:outline-none"
              />
            ))}
          </div>

          <div className="mt-5 border-t border-slate-800 pt-4">
            <label className="block text-xs font-medium text-slate-300">
              Add Custom Annotation
            </label>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="e.g., RELIEF ROUTE OPEN"
                className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#18181D] px-2.5 py-1.5 text-xs text-white placeholder:text-[#7F7F8C] focus:border-[#4C68C9] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddAnnotation}
                className="flex items-center justify-center bg-amber-500 px-2.5 text-slate-950 hover:bg-amber-400"
                title="Add annotation"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
