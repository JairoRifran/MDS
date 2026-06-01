const wizard = document.querySelector("[data-wizard]");

if (wizard) {
  const steps = [...wizard.querySelectorAll(".wizard-step")];
  const prev = wizard.querySelector("[data-prev]");
  const next = wizard.querySelector("[data-next]");
  const submit = wizard.querySelector("[data-submit]");
  const label = wizard.querySelector("[data-step-label]");
  const bar = wizard.querySelector("[data-step-bar]");
  let current = 0;

  function render() {
    steps.forEach((step, index) => step.classList.toggle("is-active", index === current));
    if (prev) prev.disabled = current === 0;
    if (next) next.classList.toggle("is-hidden", current === steps.length - 1);
    if (submit) submit.classList.toggle("is-hidden", current !== steps.length - 1);
    if (label) label.textContent = `Paso ${current + 1} de ${steps.length}`;
    if (bar) bar.style.width = `${((current + 1) / steps.length) * 100}%`;
  }

  if (next) {
    next.addEventListener("click", () => {
      const inputs = [...steps[current].querySelectorAll("input, textarea, select")];
      const invalid = inputs.find((input) => !input.checkValidity());
      if (invalid) {
        invalid.reportValidity();
        return;
      }
      current = Math.min(current + 1, steps.length - 1);
      render();
    });
  }

  if (prev) {
    prev.addEventListener("click", () => {
      current = Math.max(current - 1, 0);
      render();
    });
  }

  wizard.querySelectorAll(".answer-cards input").forEach((input) => {
    input.addEventListener("change", () => {
      input.closest(".answer-cards").querySelectorAll("label").forEach((card) => {
        card.classList.toggle("is-selected", card.contains(input) && input.checked);
      });
    });
  });

  render();
}
