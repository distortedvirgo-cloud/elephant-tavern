export const MAX_OUTPUT = 16_384;
const MAX_SOURCE_CHARS = 100_000;

/** Every source is sent whole so edits can still cite exact text. */
export async function collectProposals(context, sources, complete) {
    const batches = [];
    let batch = [], size = 0;
    for (const source of sources) {
        const length = JSON.stringify(source).length + 1;
        if (batch.length && size + length > MAX_SOURCE_CHARS) {
            batches.push(batch);
            batch = [];
            size = 0;
        }
        batch.push(source);
        size += length;
    }
    if (batch.length) batches.push(batch);

    const reasons = new Set();
    const edits = [];
    async function readBatch(input, budget, evidence = context) {
        let proposal;
        try {
            const raw = await complete(JSON.stringify({ ...evidence, sources: input }), budget);
            proposal = JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/giu, ''));
            if (!Array.isArray(proposal?.edits)) throw new Error('Invalid editor proposal');
        } catch (error) {
            const message = [error?.message ?? String(error), error?.cause?.message].filter(Boolean).join(' ');
            const contextLimit = /context.length|context window|input.{0,30}(?:too long|tokens exceeded)|(?:prompt|input) (?:is )?too long|reduce.{0,30}input/i.test(message);
            const outputLimit = /max(?:imum)?[ _-](?:output[ _-])?tokens|max(?:imum)? completion(?: length| tokens)|output.{0,40}(?:limit|must be|exceed)/i.test(message);
            const incomplete = error instanceof SyntaxError || message === 'helper-response-truncated';
            if (!incomplete && ((contextLimit && budget > 8192) || (outputLimit && budget > 2048))) {
                return readBatch(input, budget / 2, evidence);
            }
            if (contextLimit && input.length === 1) {
                if (evidence === context) {
                    return readBatch(input, Math.min(budget, 4096), {
                        ...context, instructionsSent: undefined, recent: context.recent?.slice(-6000), answer: context.answer?.slice(-6000),
                    });
                }
                if (budget > 2048) return readBatch(input, budget / 2, evidence);
            }
            if (input.length < 2 || !(incomplete || contextLimit)) throw error;
            const mid = Math.ceil(input.length / 2);
            const first = await readBatch(input.slice(0, mid), budget, evidence);
            return (await readBatch(input.slice(mid), budget, evidence)) || first;
        }
        const allowed = new Set(input.map(source => source.id));
        const matched = proposal.edits.filter(edit => allowed.has(edit?.id));
        if (matched.length && typeof proposal.reason === 'string') reasons.add(proposal.reason.trim());
        edits.push(...matched);
        return proposal.reason;
    }

    let diagnosis;
    for (const sourceBatch of batches) diagnosis = (await readBatch(sourceBatch, MAX_OUTPUT)) || diagnosis;
    return { reason: [...reasons].filter(Boolean).join('\n\n') || diagnosis, edits };
}
