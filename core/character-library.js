// IDs and filenames are stable across display name changes.
export const characters = [
  ["character-01", "Hulk", "Gemini_Generated_Image_3f33dca8e9682678.png"],
  ["character-02", "Captain America", "Gemini_Generated_Image_7627deb0f2b87646 (1).png"],
  ["character-03", "Thor", "Gemini_Generated_Image_7627deb0f2b87646 (2).png"],
  ["character-04", "Loki", "Gemini_Generated_Image_7627deb0f2b87646 (3).png"],
  ["character-05", "Iron Man", "Gemini_Generated_Image_7627deb0f2b87646.png"],
  ["character-06", "Black Widow", "Gemini_Generated_Image_9f69679613c601e1.png"],
  ["character-07", "Scarlet Witch", "Gemini_Generated_Image_d4b97dbf6b9cf591 (1).png"],
  ["character-08", "Black Panther", "Gemini_Generated_Image_d4b97dbf6b9cf591 (2).png"],
  ["character-09", "Doctor Strange", "Gemini_Generated_Image_d4b97dbf6b9cf591 (3).png"],
  ["character-10", "Wolverine", "Gemini_Generated_Image_d4b97dbf6b9cf591 (4).png"],
  ["character-11", "Cyclops", "Gemini_Generated_Image_d4b97dbf6b9cf591 (5).png"],
  ["character-12", "Magneto", "Gemini_Generated_Image_d4b97dbf6b9cf591 (6).png"],
  ["character-13", "Hawkeye", "Gemini_Generated_Image_d4b97dbf6b9cf591.png"],
].map(([id, name, file]) => ({
  id, name, image: new URL(`../assets/characters/${file}`, import.meta.url).href,
}));

export function getCharacter(id) {
  return characters.find((character) => character.id === id);
}
