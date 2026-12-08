// Tap Mark and he changes his mind about how he feels.
const moods = ["happy", "excited", "celebrating", "thinking", "sleepy", "error"];

for (const button of document.querySelectorAll(".mark")) {
  const img = button.querySelector("img");
  let mood = 0;
  button.addEventListener("click", () => {
    mood = (mood + 1) % moods.length;
    img.src = img.src.replace(/mascot\.[a-z]+\.svg$/, `mascot.${moods[mood]}.svg`);
    button.classList.remove("hop");
    void button.offsetWidth; // restart the animation
    button.classList.add("hop");
  });
}
