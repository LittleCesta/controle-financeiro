// Um único modal serve a todos os botões "Remover": cada botão informa a rota e o texto
const dlg = document.getElementById("confirm");
if (dlg) {
  document.querySelectorAll("[data-action]").forEach((b) =>
    b.addEventListener("click", () => {
      dlg.querySelector("form").action = b.dataset.action;
      document.getElementById("confirm-text").textContent = b.dataset.confirm;
      dlg.showModal();
    }),
  );
  document
    .getElementById("confirm-cancel")
    ?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
}

// Seleciona o link de convite ao clicar no campo
document.querySelectorAll("[data-select-on-click]").forEach((input) => {
  input.addEventListener("click", () => input.select());
});

// Botão de copiar link com feedback visual e fallback para ambientes sem Clipboard API
document.querySelectorAll("[data-copy-target]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const input = document.getElementById(btn.dataset.copyTarget);
    if (!input) return;
    const original = btn.textContent;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(input.value);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      input.select();
      copied = document.execCommand?.("copy") ?? false;
    }
    btn.textContent = copied ? "Copiado!" : "Selecione e copie";
    setTimeout(() => {
      btn.textContent = original;
    }, 2000);
  });
});

// Envia filtros/ordenação automaticamente sem atributos onchange inline (compatível com CSP)
document.querySelectorAll("[data-auto-submit]").forEach((el) => {
  el.addEventListener("change", () => el.form?.submit());
});
