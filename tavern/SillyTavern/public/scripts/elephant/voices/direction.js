import { lineHints } from './delivery.js';
import { visibleText } from '../stage/visible.js';
import { sceneObjects } from './objects.js';
import { hashText } from '../memory/translate.js';
import { render } from '../game/prompts.js';

// The ordinal is presentation metadata, never part of stored chat or proof quotes.
export function numberedLines(source, limit = 9000) {
    let count = 0;
    const visible = visibleText(source.replace(/<br\s*\/?>/gi,'\n').replace(/([^\s])[^\S\n]*?(?=<!--\s*actor\b)/gi,'$1\n'));
    const numbered = visible.split(/\r?\n/).map(line => !line.trim() || /^\s*\[\s*🕐/u.test(line) ? line : '[' + (++count) + '] ' + line).join('\n');
    return count <= 60 && numbered.length <= limit ? numbered : visible;
}

export function castHints(source, settings) {
    if (settings?.separateVoices === false) return '';
    const hints = lineHints(source);
    return hints.length ? '\n' + render('cast_hints', { hints:JSON.stringify(hints) }) : '';
}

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
    if (report?.direction && typeof report.direction === 'object') {
        // Some providers close direction one brace early. Keep nested fields authoritative.
        for (const field of ['objects','art']) if (report[field] != null) report.direction[field] ??= report[field];
    }
    if (report || typeof text !== 'string') return report;
    const tail = text.match(/,\s*"direction"\s*:\s*\{/);
    return tail ? parse(text.slice(0, tail.index) + '}') : null;
}

export function cleanDirection(raw, source) {
    if (!raw || typeof raw !== 'object') return null;
    const cast = Array.isArray(raw.cast) ? raw.cast.slice(0, 60).map(name =>
        typeof name === 'string' && /^[\p{L}\p{M}\p{N} .’'_-]{1,48}$/u.test(name) ? name.trim() : '') : [];
    function ordinal(value) {
        const n = typeof value === 'string' && /^\d{1,2}$/.test(value.trim()) ? Number(value) : value;
        return Number.isInteger(n) && n >= 1 && n <= 60 ? n : 0;
    }
    const beat = ordinal(raw.beat);
    const artBeat = ordinal(raw.artBeat) || beat;
    const effect = typeof raw.fx === 'string' ? raw.fx.trim().toLowerCase() : '';
    const fx = ['whisper','shout','signal','thought','reveal','fear','warm','cold','hypnosis','stammer','memory','chime'].includes(effect) ? effect : '';
    const art = typeof raw.art === 'string' && raw.art.length <= 1800 ? raw.art : '';
    const focus = typeof raw.focus === 'string' && raw.focus.length <= 48 && source.includes(raw.focus) ? raw.focus.trim() : '';
    const impact = ['glass','strike','venom','freeze','blackout'].includes(raw.impact) ? raw.impact : '';
    return { hash: hashText(source), focus, impact, cast, beat, artBeat, fx, art, objects: sceneObjects(raw.objects, source), overlay: raw.overlay === true };
}

// Graphics are rebuilt from a small XML vocabulary. No parsed element, stylesheet,
// URL, event handler or model-provided text is ever attached to the document.
const tags = new Set(['div','span','svg','g','path','circle','line','rect','ellipse','polygon','polyline']);
const svgNS = 'http://www.w3.org/2000/svg';
const paint = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|none|currentColor)$/i;
const numeric = /^-?\d{1,3}(?:\.\d{1,3})?%?$/;

export function graphic(xml) {
    if (!xml || xml.length > 1800 || /[&!?]|\b(?:src|href)\s*=/i.test(xml)) return null;
    xml = xml.trim().replace(/^```(?:html|xml|svg)?\s*([\s\S]*?)\s*```$/i, '$1');
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    if (!['svg','div'].includes(root.nodeName) || root.querySelectorAll('*').length > 45) return null;
    // Some models close the SVG after the text slot. Keep chat text in HTML.
    const misplaced = root.querySelector(':scope > svg > slot');
    if (root.nodeName === 'div' && misplaced && !root.querySelector(':scope > slot')) {
        misplaced.parentNode.after(misplaced);
    }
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
            else if (svg && name === 'stroke-linecap' && ['round','square','butt'].includes(value)) el.setAttribute(name, value);
            else if (svg && name === 'stroke-linejoin' && ['round','bevel','miter'].includes(value)) el.setAttribute(name, value);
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
