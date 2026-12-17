import { sceneObjects } from './objects.js';
import { hashText } from '../memory/translate.js';
import { render } from '../game/prompts.js';

export function directionPrompt(settings) {
    const voices = settings?.separateVoices !== false;
    return [
        voices && render('cast_lines'),
        voices && settings?.effects !== false && settings?.storyArt !== false && render('cast_art'),
        settings?.sceneObjects !== false && render('scene_objects'),
    ].filter(Boolean).join('\n');
}

// A malformed optional decoration must not invalidate an otherwise complete report.
// Only accept a prefix that parses as a complete object before the final field.
export function readReport(text, parse) {
    const report = parse(text);
    if (report || typeof text !== 'string') return report;
    const tail = text.match(/,\s*"direction"\s*:\s*\{/);
    return tail ? parse(text.slice(0, tail.index) + '}') : null;
}

export function cleanDirection(raw, source) {
    if (!raw || typeof raw !== 'object') return null;
    const cast = Array.isArray(raw.cast) ? raw.cast.slice(0, 60).map(name =>
        typeof name === 'string' && /^[\p{L}\p{M}\p{N} .’'_-]{1,48}$/u.test(name) ? name.trim() : '') : [];
    const beat = Number.isInteger(raw.beat) && raw.beat >= 1 && raw.beat <= 60 ? raw.beat : 0;
    const fx = ['whisper','shout','signal','thought','reveal','fear','warm'].includes(raw.fx) ? raw.fx : '';
    const art = typeof raw.art === 'string' && raw.art.length <= 1800 ? raw.art : '';
    return { hash: hashText(source), cast, beat, fx, art, objects: sceneObjects(raw.objects, source), overlay: raw.overlay === true };
}

// Graphics are rebuilt from a small XML vocabulary. No parsed element, stylesheet,
// URL, event handler or model-provided text is ever attached to the document.
const tags = new Set(['div','span','svg','g','path','circle','line','rect','ellipse','polygon','polyline']);
const svgNS = 'http://www.w3.org/2000/svg';
const paint = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|none|currentColor)$/i;
const numeric = /^-?\d{1,3}(?:\.\d{1,3})?%?$/;

export function graphic(xml) {
    if (!xml || xml.length > 1800 || /[&!?]|\b(?:src|href)\s*=/i.test(xml)) return null;
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    if (!['svg','div'].includes(root.nodeName) || root.querySelectorAll('*').length > 45) return null;
    let shapes = 0;
    let slot = false;
    function build(node, depth, svg) {
        const tag = node.nodeName;
        if (tag === 'slot' && !slot && !svg && depth === 1) {
            slot = true;
            const placeholder = document.createElement('div');
            placeholder.className = 'et-line-slot';
            return placeholder;
        }
        if (!tags.has(tag) || depth > 6 || (svg && ['div','span','svg'].includes(tag))) return null;
        if (!svg && !['div','span','svg'].includes(tag)) return null;
        const el = svg || tag === 'svg' ? document.createElementNS(svgNS, tag) : document.createElement(tag);
        if (tag === 'svg') {
            el.setAttribute('viewBox', '0 0 300 90');
            el.setAttribute('fill', 'none');
            el.setAttribute('stroke', 'currentColor');
        }
        if (svg && tag !== 'g') shapes++;
        for (const { name, value } of node.attributes) {
            if (name === 'motion' && ['pulse','spin','float','draw','scan'].includes(value)) {
                el.classList.add('et-art-' + value);
                if (value === 'draw' && tag === 'path') el.setAttribute('pathLength', '1');
            } else if (['fill','stroke','color'].includes(name) && paint.test(value)) el.setAttribute(name, value);
            else if (['x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','width','height','stroke-width','opacity'].includes(name) && numeric.test(value)) el.setAttribute(name, value);
            else if (['d','points','stroke-dasharray'].includes(name) && /^[MmZzLlHhVvCcSsQqTtAa0-9., +\-]+$/.test(value)) el.setAttribute(name, value);
            else if (name === 'style') {
                for (const pair of value.split(';')) {
                    const [key, val] = pair.split(':').map(s => s.trim());
                    if (!val) continue;
                    if ((['background','color','border-color'].includes(key) && paint.test(val))
                        || (['border-radius','padding','gap'].includes(key) && /^\dpx$/.test(val))
                        || (key === 'border' && /^1px solid #[\da-f]{6}$/i.test(val))) el.style.setProperty(key, val);
                }
            }
        }
        for (const child of node.children) {
            const safe = build(child, depth + 1, svg || tag === 'svg');
            if (safe) el.append(safe);
        }
        return el;
    }
    const result = build(root, 0, false);
    return shapes || slot ? result : null;
}
