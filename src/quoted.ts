/** A page of text in a field would be long to read, and one can ask for the picture. */
const MOST = 500;
/** On one line, whatever an app writes: with a quote or a line break in a label it could go on as if it were us. */
export const quoted = (text: string) =>
  JSON.stringify(text.length > MOST ? `${text.slice(0, MOST)}…` : text).replaceAll(
    /[\u007F-\u009F\u2028\u2029]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
