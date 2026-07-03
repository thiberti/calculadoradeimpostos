/* =========================================================
   Calculadora de Impostos — motor de cálculo v2
   Composição de base por tributo, conforme:
   - ICMS: LC 87/1996 (Lei Kandir), art. 13 §§1º e 2º
   - IPI: Decreto 7.212/2010 (RIPI), art. 190
   - PIS/COFINS: Leis 10.637/2002, 10.833/2003 e RE 574.706/STF (Tema 69)
   - IBS/CBS: LC 214/2025
   - DIFAL: EC 87/2015
   - ICMS-ST: Convênio ICMS 142/2018
   ========================================================= */

const REGIMES_PIS_COFINS = {
  cumulativo: { pis: 0.65, cofins: 3.00 },
  "nao-cumulativo": { pis: 1.65, cofins: 7.60 },
};

const FASES_REFORMA = {
  teste: { cbs: 0.90, ibs: 0.10 },
  referencia: { cbs: 8.80, ibs: null },
};

function parseNumero(valorTexto) {
  if (valorTexto === undefined || valorTexto === null || valorTexto === "") return 0;
  const n = parseFloat(String(valorTexto).replace(/\./g, "").replace(",", "."));
  return isNaN(n) ? 0 : n;
}

function formatarMoeda(valor) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function el(id) { return document.getElementById(id); }
function marcado(id) { return el(id) && el(id).checked; }
function numDe(id) { return parseNumero(el(id) ? el(id).value : ""); }

/* ---------- Ajusta padrões conforme o tipo de operação ---------- */
function aplicarTipoOperacao() {
  const tipo = el("tipo-operacao").value;
  const chkIpiBase = el("icms-soma-ipi");
  const notaIpi = el("nota-icms-ipi");

  if (tipo === "venda-revenda") {
    chkIpiBase.checked = false;
    notaIpi.textContent = "Venda entre contribuintes com destino a revenda/industrialização: o IPI NÃO integra a base do ICMS (art. 13, §2º, LC 87/96).";
  } else if (tipo === "venda-consumidor") {
    chkIpiBase.checked = true;
    notaIpi.textContent = "Venda a consumidor final / uso e consumo: o IPI integra a base do ICMS, pois não configura fato gerador de ambos entre contribuintes destinados à revenda.";
  } else {
    chkIpiBase.checked = false;
    notaIpi.textContent = "Confirme a destinação do produto: se for para uso/consumo ou ativo do adquirente, o IPI deve compor a base do ICMS.";
  }
}

/* ---------- Cálculo do IPI ---------- */
function calcularIPI(shared) {
  if (!marcado("chk-ipi")) return { ativo: false, base: 0, valor: 0, aliq: 0 };

  let base = shared.valor;
  if (marcado("ipi-soma-frete")) base += shared.frete;
  if (marcado("ipi-soma-seguro")) base += shared.seguro;
  if (marcado("ipi-soma-despesas")) base += shared.despesas;
  base -= shared.desconto;
  if (base < 0) base = 0;

  const aliq = numDe("aliq-ipi");
  const valor = base * (aliq / 100);
  return { ativo: true, base, valor, aliq };
}

/* ---------- Cálculo do ICMS (+ DIFAL + ICMS-ST opcionais) ---------- */
function calcularICMS(shared, ipiResultado) {
  if (!marcado("chk-icms")) return { ativo: false, base: 0, valor: 0, aliq: 0, difal: null, st: null };

  let base = shared.valor;
  if (marcado("icms-soma-frete")) base += shared.frete;
  if (marcado("icms-soma-seguro")) base += shared.seguro;
  if (marcado("icms-soma-despesas")) base += shared.despesas;
  if (marcado("icms-soma-ipi") && ipiResultado.ativo) base += ipiResultado.valor;
  base -= shared.desconto;
  if (base < 0) base = 0;

  const aliq = numDe("aliq-icms");
  const valor = base * (aliq / 100);

  let difal = null;
  if (marcado("chk-difal")) {
    const aliqDestino = numDe("difal-aliq-destino");
    const aliqInterestadual = aliq; // a alíquota informada em ICMS é tratada como a interestadual nesse cenário
    const percDifal = Math.max(aliqDestino - aliqInterestadual, 0);
    difal = { aliqDestino, aliqInterestadual, valor: base * (percDifal / 100) };
  }

  let st = null;
  if (marcado("chk-st")) {
    const mva = numDe("st-mva");
    const aliqDestinoST = numDe("st-aliq-destino") || (difal ? difal.aliqDestino : 0);
    const baseST = (base + (ipiResultado.ativo ? ipiResultado.valor : 0)) * (1 + mva / 100);
    const icmsST = Math.max(baseST * (aliqDestinoST / 100) - valor, 0);
    st = { mva, aliqDestinoST, baseST, valor: icmsST };
  }

  return { ativo: true, base, valor, aliq, difal, st };
}

/* ---------- Cálculo de PIS/COFINS ---------- */
function calcularPisCofins(shared, icmsResultado) {
  if (!marcado("chk-piscofins")) return { ativo: false, basePis: 0, baseCofins: 0, valorPis: 0, valorCofins: 0 };

  const regime = el("regime-pis-cofins").value;
  const aliqPis = numDe("aliq-pis");
  const aliqCofins = numDe("aliq-cofins");

  let base = shared.valor + shared.frete + shared.seguro + shared.despesas - shared.desconto;

  if (marcado("chk-excluir-icms-piscofins")) {
    let valorIcmsExcluir = 0;
    if (icmsResultado.ativo) {
      valorIcmsExcluir = icmsResultado.valor;
    } else {
      valorIcmsExcluir = numDe("icms-manual-excluir");
    }
    base -= valorIcmsExcluir;
  }
  if (base < 0) base = 0;

  return {
    ativo: true,
    base,
    valorPis: base * (aliqPis / 100),
    valorCofins: base * (aliqCofins / 100),
    aliqPis,
    aliqCofins,
  };
}

/* ---------- Cálculo de CBS/IBS ---------- */
function calcularCbsIbs(shared) {
  if (!marcado("chk-cbsibs")) return { ativo: false, base: 0, valorCbs: 0, valorIbs: 0 };

  let base = shared.valor;
  if (marcado("cbsibs-soma-frete")) base += shared.frete;
  if (marcado("cbsibs-soma-seguro")) base += shared.seguro;
  if (marcado("cbsibs-soma-despesas")) base += shared.despesas;
  base -= shared.desconto;
  if (base < 0) base = 0;

  const aliqCbs = numDe("aliq-cbs");
  const aliqIbs = numDe("aliq-ibs");

  return {
    ativo: true,
    base,
    valorCbs: base * (aliqCbs / 100),
    valorIbs: base * (aliqIbs / 100),
    aliqCbs,
    aliqIbs,
  };
}

function aplicarRegimePisCofins() {
  const regime = REGIMES_PIS_COFINS[el("regime-pis-cofins").value];
  el("aliq-pis").value = regime.pis.toString().replace(".", ",");
  el("aliq-cofins").value = regime.cofins.toString().replace(".", ",");
}

function aplicarFaseReforma() {
  const fase = FASES_REFORMA[el("fase-reforma").value];
  el("aliq-cbs").value = fase.cbs.toString().replace(".", ",");
  el("aliq-ibs").value = fase.ibs !== null ? fase.ibs.toString().replace(".", ",") : "";
  el("aliq-ibs").placeholder = fase.ibs !== null ? "" : "ainda não definida";
}

function alternarCorpo(checkboxId, corpoId) {
  const chk = el(checkboxId);
  const corpo = el(corpoId);
  if (!chk || !corpo) return;
  corpo.classList.toggle("escondido", !chk.checked);
}

function linhaResultado(nome, aliqTexto, valor, sub) {
  const tr = document.createElement("tr");
  if (sub) tr.className = "linha-sub";
  tr.innerHTML = `<td>${nome}</td><td>${aliqTexto}</td><td>${formatarMoeda(valor)}</td>`;
  return tr;
}

function calcularTudo(e) {
  if (e) e.preventDefault();

  const shared = {
    valor: numDe("valor-mercadoria"),
    frete: numDe("valor-frete"),
    seguro: numDe("valor-seguro"),
    despesas: numDe("valor-despesas"),
    desconto: numDe("valor-desconto"),
  };

  if (shared.valor <= 0) {
    alert("Informe o valor da mercadoria/serviço.");
    return;
  }

  const ipi = calcularIPI(shared);
  const icms = calcularICMS(shared, ipi);
  const pisCofins = calcularPisCofins(shared, icms);
  const cbsIbs = calcularCbsIbs(shared);

  const corpo = el("tabela-resultado-corpo");
  corpo.innerHTML = "";
  let total = 0;

  if (icms.ativo) {
    corpo.appendChild(linhaResultado("ICMS", icms.aliq.toFixed(2) + "%", icms.valor));
    total += icms.valor;
    if (icms.difal) {
      corpo.appendChild(linhaResultado("DIFAL (destino)", Math.max(icms.difal.aliqDestino - icms.difal.aliqInterestadual, 0).toFixed(2) + "%", icms.difal.valor, true));
      total += icms.difal.valor;
    }
    if (icms.st) {
      corpo.appendChild(linhaResultado("ICMS-ST (retido)", icms.st.aliqDestinoST.toFixed(2) + "%", icms.st.valor, true));
      total += icms.st.valor;
    }
  }
  if (ipi.ativo) {
    corpo.appendChild(linhaResultado("IPI", ipi.aliq.toFixed(2) + "%", ipi.valor));
    total += ipi.valor;
  }
  if (pisCofins.ativo) {
    corpo.appendChild(linhaResultado("PIS", pisCofins.aliqPis.toFixed(2) + "%", pisCofins.valorPis));
    corpo.appendChild(linhaResultado("COFINS", pisCofins.aliqCofins.toFixed(2) + "%", pisCofins.valorCofins));
    total += pisCofins.valorPis + pisCofins.valorCofins;
  }
  if (cbsIbs.ativo) {
    corpo.appendChild(linhaResultado("CBS", cbsIbs.aliqCbs.toFixed(2) + "%", cbsIbs.valorCbs));
    corpo.appendChild(linhaResultado("IBS", cbsIbs.aliqIbs.toFixed(2) + "%", cbsIbs.valorIbs));
    total += cbsIbs.valorCbs + cbsIbs.valorIbs;
  }

  if (corpo.children.length === 0) {
    alert("Selecione ao menos um imposto para calcular.");
    return;
  }

  el("res-total-tributos").textContent = formatarMoeda(total);
  el("res-valor-final").textContent = formatarMoeda(shared.valor + shared.frete + shared.seguro + shared.despesas - shared.desconto + total);

  const resultado = el("resultado");
  resultado.classList.add("ativo");
  resultado.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function mascararMoeda(input) {
  input.addEventListener("blur", function () {
    const num = parseNumero(input.value);
    input.value = num > 0 ? num.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
  });
}

function inicializar() {
  const form = el("form-calculadora");
  if (!form) return;

  form.addEventListener("submit", calcularTudo);

  el("tipo-operacao").addEventListener("change", aplicarTipoOperacao);
  aplicarTipoOperacao();

  el("regime-pis-cofins").addEventListener("change", aplicarRegimePisCofins);
  el("fase-reforma").addEventListener("change", aplicarFaseReforma);

  // Mostrar/ocultar corpo de cada card conforme checkbox principal
  [
    ["chk-icms", "corpo-icms"],
    ["chk-ipi", "corpo-ipi"],
    ["chk-piscofins", "corpo-piscofins"],
    ["chk-cbsibs", "corpo-cbsibs"],
  ].forEach(([chkId, corpoId]) => {
    el(chkId).addEventListener("change", () => alternarCorpo(chkId, corpoId));
  });

  // Mostrar campo manual de ICMS a excluir do PIS/COFINS apenas se ICMS não for calculado
  function atualizarCampoIcmsManual() {
    const precisaManual = marcado("chk-excluir-icms-piscofins") && !marcado("chk-icms");
    el("bloco-icms-manual").classList.toggle("escondido", !precisaManual);
  }
  el("chk-excluir-icms-piscofins").addEventListener("change", atualizarCampoIcmsManual);
  el("chk-icms").addEventListener("change", atualizarCampoIcmsManual);
  atualizarCampoIcmsManual();

  // Máscaras de moeda nos campos de valor
  ["valor-mercadoria", "valor-frete", "valor-seguro", "valor-despesas", "valor-desconto", "icms-manual-excluir"]
    .forEach((id) => { if (el(id)) mascararMoeda(el(id)); });
}

document.addEventListener("DOMContentLoaded", inicializar);
