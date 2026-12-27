// The Adjust sliders. They run from -100 to 100 unless "low" says otherwise. 0 changes nothing.
export const GROUPS = [
  { name: 'Light', items: [
    { id: 'exposure', name: 'Exposure', hint: 'makes the whole photo lighter or darker, like letting in more light.' },
    { id: 'brilliance', name: 'Brilliance', hint: 'lifts dark areas and calms bright ones, so the photo looks livelier.' },
    { id: 'highlights', name: 'Highlights', hint: 'changes only the brightest parts, such as sky or shiny skin.' },
    { id: 'shadows', name: 'Shadows', hint: 'changes only the darkest parts. Move right to see into them.' },
    { id: 'contrast', name: 'Contrast', hint: 'widens or narrows the gap between light and dark.' },
    { id: 'brightness', name: 'Brightness', hint: 'lightens or darkens the middle tones and leaves black and white alone.' },
    { id: 'blackpoint', name: 'Black point', hint: 'decides how dark something must be to turn fully black.' } ] },
  { name: 'Colour', items: [
    { id: 'saturation', name: 'Saturation', hint: 'makes every colour stronger or weaker. Far left is black and white.' },
    { id: 'vibrance', name: 'Vibrance', hint: 'strengthens the duller colours and goes easy on skin.' },
    { id: 'warmth', name: 'Warmth', hint: 'left is cooler and bluer, right is warmer and more golden.' },
    { id: 'tint', name: 'Tint', hint: 'left is greener, right is pinker. Good for fixing odd indoor light.' } ] },
  { name: 'Detail', items: [
    { id: 'sharpness', name: 'Sharpness', low: 0, hint: 'makes fine edges crisper, such as eyelashes and hair.' },
    { id: 'definition', name: 'Definition', low: 0, hint: 'brings out shape and texture. Go gently on faces.' },
    { id: 'noise', name: 'Noise reduction', low: 0, hint: 'smooths the speckles that show in dim photos.' },
    { id: 'vignette', name: 'Vignette', hint: 'right darkens the corners, left lightens them.' } ] },
  { name: 'Film', items: [
    { id: 'cool', name: 'Teal shadows', low: 0, hint: 'turns dark areas blue-green, as many films do, and goes easy on skin.' },
    { id: 'golden', name: 'Golden light', low: 0, hint: 'adds gold to the bright areas.' },
    { id: 'fade', name: 'Faded print', low: 0, hint: 'softens black to grey, like an old photograph.' },
    { id: 'grain', name: 'Film grain', low: 0, hint: 'adds the fine texture of film.' } ] },
  { name: 'Mood', items: [
    { id: 'sun', name: 'Sun glow', low: 0, hint: 'adds low sun behind people, with a glowing edge on their hair and shoulders.' },
    { id: 'haze', name: 'Golden mist', low: 0, hint: 'fills the air with warm, hazy light.' },
    { id: 'backdrop', name: 'Darker background', low: 0, hint: 'darkens everything except the people.' },
    { id: 'greens', name: 'Earthy greens', low: 0, hint: 'turns bright grass and leaves a deeper olive.' } ] },
];

// Each look is only a set of slider positions, so anything it does can be changed in Adjust.
export const LOOKS = [
  { id: 'original', name: 'No look', set: {} },
  { id: 'fresh', name: 'Fresh', set: { brilliance: 28, shadows: 12, highlights: -14, vibrance: 22, definition: 10, sharpness: 22 } },
  { id: 'blockbuster', name: 'Blockbuster', set: { contrast: 26, blackpoint: 14, highlights: -12, vibrance: 14, cool: 75, golden: 42, vignette: 26 } },
  { id: 'golden', name: 'Golden hour', set: { exposure: 6, warmth: 34, highlights: -22, shadows: 16, vibrance: 14, golden: 55, vignette: 12 } },
  { id: 'backsun', name: 'Back sun', set: { exposure: -42, highlights: -20, contrast: 28, blackpoint: 10, vibrance: 8, warmth: 62, golden: 50, sun: 42, greens: 25, vignette: 14 } },
  { id: 'mist', name: 'Sun mist', set: { exposure: -24, highlights: -14, warmth: 60, golden: 45, sun: 22, haze: 58, greens: 40 } },
  { id: 'dark', name: 'Dark', set: { exposure: -52, highlights: -30, contrast: 8, blackpoint: 8, saturation: -10, warmth: 34, backdrop: 40, greens: 90, vignette: 22 } },
  { id: 'moody', name: 'Moody', set: { exposure: -16, highlights: -30, contrast: 22, blackpoint: 16, saturation: -30, cool: 28, definition: 14, vignette: 42 } },
  { id: 'film', name: 'Old film', set: { contrast: -4, highlights: -18, saturation: -14, warmth: 12, golden: 20, fade: 62, grain: 42 } },
  { id: 'dream', name: 'Dreamy', set: { exposure: 20, brilliance: 14, contrast: -20, saturation: -8, tint: 10, warmth: 8, fade: 26, vignette: -14 } },
  { id: 'night', name: 'City night', set: { exposure: -8, warmth: -34, tint: 10, contrast: 24, vibrance: 22, cool: 55, vignette: 32 } },
  { id: 'mono', name: 'Black and white', set: { saturation: -100, contrast: 20, blackpoint: 8, definition: 14, sharpness: 12 } },
  { id: 'noir', name: 'Noir', set: { saturation: -100, exposure: -8, contrast: 55, blackpoint: 28, vignette: 56, grain: 34 } },
];
