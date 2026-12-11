// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Face transplant and Smash & Mash, from the Spellbook's drop screen.
//
// Face transplant edits the very picture she dropped: same pose, art, makeup,
// hair and background, with only the face changed to someone she picks (up to
// three, from her drawers or a one-off upload). Smash & Mash blends two
// pictures into one new one. Neither wears a look: both keep their own style.
// The pictures go to the engine in a fixed order (Image 1, 2, 3, 4) and the
// words below say what each one is.

export type TransformKind = 'face-transplant' | 'smash';
export const MAX_FACES = 3;
export const MAX_ASSIGNMENTS = 1000;
export const MAX_EXTRA_CHANGES = 4000;

export class TransformError extends Error {}

export const FACE_TRANSPLANT_PROMPT = `Task: repaint the face of the subject in Image 1 so that it shows the person from Image 2, while the picture as a whole stays exactly the artwork it already is.

What to take from Image 2
Study only who the person is: the overall outline of their face, the shape and set of their eyes, the line of their brows, the form of their nose, the shape of their mouth, their cheekbones and jaw, and how far apart all of these sit from one another. Image 2 is a likeness guide. Do not carry over its lighting, camera, photo quality, colours or finish.

How to draw it
Rebuild the face in Image 1 around that likeness, firmly enough that someone who knows the person from Image 2 would recognise them at a glance. Do it in the hand that made Image 1: keep its proportions and stylisation, its eye size and how its eyes are drawn, its line work, brush marks, shading, softness, texture and how much detail it carries. If the eyes in Image 1 are large and stylised, they stay large and stylised; only their underlying shape and spacing move toward the new person. Treat the jaw, cheeks, mouth and nose the same way.

What must not change
Everything else belongs to Image 1 and stays as it is:
- the tilt and turn of the head, the pose, the camera angle and where the eyes are looking
- the colour and texture of the skin
- the expression on the face
- every bit of makeup: lip colour, blush, eyeshadow, liner and lashes, with the same colours, shapes, placement and strength
- the hairstyle, hair colour and where the hair falls
- lighting, colour grade, surface texture and finish
- the body, clothes, accessories, background and framing

Blending
Work the new face into the existing painting so there are no seams, patches or changes in rendering around it. The edit should read as if the original artist had painted this person from the start.

Check before finishing
The face is clearly the person from Image 2. The picture is still clearly Image 1: same makeup, same stylisation, same expression, same colours, same finish. The person is new; the artwork is not.
Return a single finished image.`;

export const SMASH_PROMPT = `Task: make one brand-new image whose parents are Image 1 and Image 2, with each picture counting equally.

Think of it as a single artist who loved both pictures and painted something new that carries both of them. Mix what each one is best at into one design: the subject, the style of rendering, the colours, the light, the textures, the composition and the mood. Keep the features that make each picture recognisable, but rework them so they belong together in one scene rather than sitting next to each other.

Balance: aim for an even half-and-half mix. The exception is when one picture is plainly the main subject while the second is plainly a style or a setting; then let the first give the subject and the second give the look and atmosphere.

Aim for something deliberate and finished, with one consistent art style, one lighting setup and one colour scheme across the whole frame.

Avoid all of the following: two panels or a split frame, a before-and-after layout, a collage, pieces cut out and pasted in, one picture copied with stray bits of the other stuck on, styles that clash, colours that fight, light that comes from different directions, clutter, warped anatomy, patchy or uneven rendering.`;

const ORDINAL = ['first', 'second', 'third'];

/**
 * The words sent with a transformation: the fixed instructions, her extra
 * changes (Face transplant only), and what each attached picture is.
 * `faces` is how many face pictures follow the base (1-3).
 */
export function transformPrompt(kind: TransformKind, opts: { faces?: number; assignments?: string; extraChanges?: string } = {}): string {
  if (kind === 'smash') {
    if (opts.assignments?.trim() || opts.extraChanges?.trim()) throw new TransformError('Who-goes-where and extra changes belong to Face transplant only.');
    return SMASH_PROMPT;
  }
  const faces = opts.faces ?? 0;
  if (!Number.isInteger(faces) || faces < 1 || faces > MAX_FACES) throw new TransformError(`Pick one to ${MAX_FACES} faces.`);
  const assignments = (opts.assignments ?? '').trim();
  const extra = (opts.extraChanges ?? '').trim();
  if (assignments.length > MAX_ASSIGNMENTS) throw new TransformError(`Keep who-goes-where under ${MAX_ASSIGNMENTS.toLocaleString('en-US')} characters.`);
  if (extra.length > MAX_EXTRA_CHANGES) throw new TransformError(`Keep extra changes under ${MAX_EXTRA_CHANGES.toLocaleString('en-US')} characters.`);
  if (faces > 1 && !assignments) throw new TransformError('With more than one face, write who goes where, like "left: Teacup, right: me".');
  const edits = extra
    ? `\n\nEXTRA EDITS\nThese changes were asked for on purpose. Make them even where they go against the rules above, and leave everything else as described:\n${extra}`
    : '';
  return `${FACE_TRANSPLANT_PROMPT}${edits}`;
}

/** What each attached picture is, in the order they are attached. */
export function transformGuidance(kind: TransformKind, opts: { faces?: number; assignments?: string } = {}): string {
  if (kind === 'smash') {
    return 'Attachment order: Image 1, then Image 2. Both are equal parents for the blend described above; they are not character sheets, and neither one is there only for its style. Return just the one blended picture; no in-between versions, no collage.';
  }
  const faces = Math.max(1, Math.min(MAX_FACES, opts.faces ?? 1));
  const lines = Array.from({ length: faces }, (_, i) => `Image ${i + 2} is the likeness guide for the ${ORDINAL[i]} person.`);
  const many = faces > 1
    ? ' Each likeness guide stands on its own: follow the instructions above for each assigned face, using only that person\'s picture.'
    : '';
  const assignments = (opts.assignments ?? '').trim();
  return `Attachment order: Image 1 is the artwork being edited. ${lines.join(' ')}${many}`
    + (assignments ? `\nWHO GOES WHERE\n${assignments}\nAnyone not listed keeps the face they already have.` : '')
    + '\nImage 1 decides the artwork and how everything looks, apart from any extra edits asked for. The likeness guides only tell you who each person is; never copy their framing or their photo style. Return just the one edited picture; no in-between versions, no reference sheets.';
}

/** The output frame closest to the base picture's shape, from the sizes the engines offer. */
export function closestSize(width: number, height: number): string {
  const ratio = width / height;
  const choices: Array<[string, number]> = [['square', 1], ['portrait', 2 / 3], ['landscape', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16], ['4:5', 4 / 5], ['5:4', 5 / 4], ['2:3', 2 / 3], ['3:2', 3 / 2]];
  return choices.sort((a, b) => Math.abs(Math.log(a[1] / ratio)) - Math.abs(Math.log(b[1] / ratio)))[0][0];
}
