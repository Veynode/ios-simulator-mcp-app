/** Fingers and no pointer: such a device has a keyboard on its screen only, which comes up over what is there. */
export const isTouched = matchMedia("(pointer: coarse)").matches;
