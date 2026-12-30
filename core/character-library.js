// Replace the placeholder names after identifying the artwork. Keep IDs stable.
export const characters = [
  ["character-01", "Character 01", "Gemini_Generated_Image_3f33dca8e9682678.png"],
  ["character-02", "Character 02", "Gemini_Generated_Image_7627deb0f2b87646 (1).png"],
  ["character-03", "Character 03", "Gemini_Generated_Image_7627deb0f2b87646 (2).png"],
  ["character-04", "Character 04", "Gemini_Generated_Image_7627deb0f2b87646 (3).png"],
  ["character-05", "Character 05", "Gemini_Generated_Image_7627deb0f2b87646.png"],
  ["character-06", "Character 06", "Gemini_Generated_Image_9f69679613c601e1.png"],
  ["character-07", "Character 07", "Gemini_Generated_Image_d4b97dbf6b9cf591 (1).png"],
  ["character-08", "Character 08", "Gemini_Generated_Image_d4b97dbf6b9cf591 (2).png"],
  ["character-09", "Character 09", "Gemini_Generated_Image_d4b97dbf6b9cf591 (3).png"],
  ["character-10", "Character 10", "Gemini_Generated_Image_d4b97dbf6b9cf591 (4).png"],
  ["character-11", "Character 11", "Gemini_Generated_Image_d4b97dbf6b9cf591 (5).png"],
  ["character-12", "Character 12", "Gemini_Generated_Image_d4b97dbf6b9cf591 (6).png"],
  ["character-13", "Character 13", "Gemini_Generated_Image_d4b97dbf6b9cf591.png"],
].map(([id, name, file]) => ({
  id, name, image: new URL(`../assets/characters/${file}`, import.meta.url).href,
}));

export function getCharacter(id) {
  return characters.find((character) => character.id === id);
}
