const el = id => document.getElementById(id);
const offices = new Map();
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD"
});

function amount(id) {
  const input = el(id);
  if (input.value === "" || !input.validity.valid) return null;
  return Math.round(input.valueAsNumber * 100);
}

function price(cents) {
  return money.format(cents / 100);
}

function languageNeeded() {
  return el("preferred-language").value.trim();
}

function showTopics() {
  el("cost-question").hidden = !el("cost").checked;
  el("language-question").hidden = !el("language").checked;
}

function openWorksheet() {
  const selected = el("cost").checked || el("language").checked;
  el("worksheet").hidden = !selected;
  el("message").textContent = selected
    ? ""
    : "Choose a topic, enter a budget, or enter an interpreter language.";
  showTopics();
}

function updateScript() {
  const budget = amount("budget");
  const language = languageNeeded();
  const lines = ["Hi, are you accepting new dental patients?"];

  if (budget !== null) {
    lines.push(
      `I can spend up to ${price(budget)}. What would I pay for a first visit including the exam and X-rays?`,
      "Do you offer fees based on income, and what documents should I bring?"
    );
  } else if (el("cost").checked) {
    lines.push("What would I pay for the exam and X-rays? Do you offer fees based on income?");
  }

  if (language) {
    lines.push(`Can you arrange a ${language} interpreter? How far ahead should I ask?`);
  } else if (el("language").checked) {
    lines.push("Can you arrange an interpreter in my language?");
  }

  if (lines.length === 1) {
    lines.push("Who is eligible for a first visit, and what should I bring?");
  }

  el("call-script").textContent = lines.join(" ");
  if (offices.size) drawComparison();
}

function readQuote() {
  return {
    exam: amount("exam-fee"),
    xrayStatus: el("xray-status").value,
    extra: el("xray-status").value === "extra" ? amount("xray-fee") : null
  };
}

function totalFor(quote) {
  if (quote.exam === null) return null;
  if (quote.xrayStatus === "included") return quote.exam;
  if (quote.xrayStatus === "extra" && quote.extra !== null) {
    return quote.exam + quote.extra;
  }
  return null;
}

function quoteText(quote) {
  const total = totalFor(quote);
  if (total !== null) return price(total);
  if (quote.exam === null) {
    return quote.extra === null
      ? "First-visit price to confirm"
      : `Exam price to confirm + ${price(quote.extra)} for X-rays`;
  }
  if (quote.xrayStatus === "extra") {
    return `${price(quote.exam)} + X-ray fee to confirm`;
  }
  return `${price(quote.exam)} quoted. Confirm whether X-rays are included.`;
}

function updateEstimate() {
  el("xray-fee-row").hidden = el("xray-status").value !== "extra";
  el("visit-total").textContent = quoteText(readQuote());
}

function assess(office) {
  const budget = amount("budget");
  const language = languageNeeded();
  const notes = [];
  const next = [];
  let matches = budget !== null || Boolean(language);

  if (!el("budget").validity.valid) {
    return {
      fit: "Check the budget entered above.",
      next: "Enter a valid budget to compare prices.",
      matches: false
    };
  }

  if (budget !== null) {
    const total = totalFor(office.quote);
    const knownFees = (office.quote.exam ?? 0) + (office.quote.extra ?? 0);

    if (knownFees > budget) {
      const qualifier = total === null ? "At least " : "";
      notes.push(`${qualifier}${price(knownFees - budget)} over budget`);
      next.push("Do you offer an income-based fee, and what would I need to apply?");
      matches = false;
    } else if (total === null) {
      notes.push("Full price still unknown");
      next.push("What would I pay for the exam and X-rays together?");
      matches = false;
    } else {
      notes.push(total === budget ? "Exactly at budget" : `${price(budget - total)} under budget`);
    }
  }

  if (language) {
    const sameLanguage = office.language.toLowerCase() === language.toLowerCase();
    const status = sameLanguage ? office.support : "unknown";

    if (status === "yes") {
      notes.push(`${language} interpreter confirmed`);
    } else if (status === "no") {
      notes.push(`${language} interpreter unavailable`);
      next.push(`Can you refer me to a clinic that offers ${language} interpretation?`);
      matches = false;
    } else {
      notes.push(`${language} interpreter unconfirmed`);
      next.push(`Can you arrange a ${language} interpreter for my visit?`);
      matches = false;
    }
  }

  return {
    fit: notes.join(" · ") || "Enter a budget or language above to compare your needs.",
    next: next.join(" ") || "What appointment times are available, and what should I bring?",
    matches
  };
}

function makeFhirRecord(office) {
  const item = [];

  function answer(linkId, text, value) {
    item.push({ linkId, text, answer: [value] });
  }

  answer("office-name", "Which office did you call?", { valueString: office.name });

  if (office.askedCost) {
    if (office.quote.exam !== null) {
      answer("exam-fee", "First-visit price in USD", {
        valueDecimal: office.quote.exam / 100
      });
    }
    answer("xray-status", "Are X-rays included?", {
      valueString: el("xray-status").selectedOptions[0].text
    });
    if (office.quote.extra !== null) {
      answer("xray-fee", "Additional X-ray fee in USD", {
        valueDecimal: office.quote.extra / 100
      });
    }
  }

  if (office.askedLanguage) {
    if (office.language) {
      answer("requested-language", "Which interpreter language was requested?", {
        valueString: office.language
      });
    }
    if (office.support !== "unknown") {
      answer("interpreter-available", "Can the office arrange the requested interpreter?", {
        valueBoolean: office.support === "yes"
      });
    }
    if (office.note) {
      answer("interpreter-answer", "What instructions did the office give?", {
        valueString: office.note
      });
    }
  }

  return {
    resourceType: "QuestionnaireResponse",
    status: "in-progress",
    authored: new Date().toISOString(),
    item
  };
}

function heading(row, text, scope) {
  const cell = document.createElement("th");
  cell.scope = scope;
  cell.textContent = text;
  row.append(cell);
}

function drawComparison() {
  const head = el("comparison-head");
  const body = el("comparison-body");
  head.replaceChildren();
  body.replaceChildren();

  const header = head.insertRow();
  heading(header, "What matters to me", "col");

  const columns = Array.from(offices.values()).map(office => {
    heading(header, office.name, "col");
    return { office, result: assess(office) };
  });

  const fields = [
    ["Exam + X-rays", column => column.office.askedCost ? quoteText(column.office.quote) : "Not asked"],
    ["Interpreter support", column => column.office.supportText],
    ["How it fits my needs", column => column.result.fit],
    ["What to ask next", column => column.result.next]
  ];

  for (const [label, value] of fields) {
    const row = body.insertRow();
    heading(row, label, "row");
    for (const column of columns) row.insertCell().textContent = value(column);
  }

  const matches = columns.filter(c => c.result.matches).map(c => c.office.name);
  let summary = "Enter a budget or interpreter language above to check which quotes meet your needs.";

  if (!el("budget").validity.valid) {
    summary = "Enter a valid budget of zero or more, with up to two decimal places.";
  } else if (amount("budget") !== null || languageNeeded()) {
    summary = matches.length
      ? `Meets your needs based on the answers entered: ${matches.join(", ")}.`
      : "No confirmed match yet. Use the follow-up questions below, or try another clinic.";
  }

  el("fit-summary").textContent = summary;
  el("comparison").hidden = false;
}

function clearQuote() {
  el("office-name").value = "";
  el("exam-fee").value = "";
  el("xray-fee").value = "";
  el("xray-status").value = "unknown";
  el("support").value = "unknown";
  el("interpreter-answer").value = "";
  updateEstimate();
}

function saveOffice() {
  const name = el("office-name").value.trim();
  if (!name) {
    el("office-message").textContent = "Enter the office name first.";
    el("office-name").focus();
    return;
  }

  const askedCost = !el("cost-question").hidden;
  const askedLanguage = !el("language-question").hidden;
  if (askedCost && !el("exam-fee").reportValidity()) return;
  if (askedCost && el("xray-status").value === "extra" && !el("xray-fee").reportValidity()) return;

  const office = {
    name,
    askedCost,
    askedLanguage,
    quote: askedCost ? readQuote() : { exam: null, xrayStatus: "unknown", extra: null },
    language: askedLanguage ? languageNeeded() : "",
    support: askedLanguage ? el("support").value : "unknown",
    note: askedLanguage ? el("interpreter-answer").value.trim() : ""
  };

  office.supportText = askedLanguage
    ? [office.language, el("support").selectedOptions[0].text, office.note].filter(Boolean).join(" · ")
    : "Not asked";

  office.fhir = makeFhirRecord(office);
  offices.set(name.toLowerCase(), office);
  drawComparison();
  el("fhir-preview").textContent = JSON.stringify(office.fhir, null, 2);
  el("office-message").textContent = `${name} is in your comparison.`;
  clearQuote();
  el("office-name").focus();
}

function chooseClinic(name) {
  const oldName = el("office-name").value.trim();
  const hasDraft = oldName || el("exam-fee").value || el("xray-fee").value ||
    el("xray-status").value !== "unknown" || el("support").value !== "unknown" ||
    el("interpreter-answer").value.trim();

  if (name !== oldName && hasDraft) {
    if (!window.confirm(`Start a worksheet for ${name} and clear the unfinished entry?`)) return;
    clearQuote();
  }

  if (!el("cost").checked && !el("language").checked) el("cost").checked = true;
  openWorksheet();
  updateScript();
  el("office-name").value = name;
  el("office-message").textContent = "";
  el("office-name").focus();
}

function showClinics() {
  const county = el("county").value;
  const listings = directory.get(county) ?? [];
  const list = el("clinic-list");
  list.replaceChildren();
  el("clinic-count").textContent = county
    ? `${listings.length} ${listings.length === 1 ? "listing" : "listings"} for ${county} County.`
    : "";

  for (const clinic of listings) {
    const card = document.createElement("article");
    const title = document.createElement("h3");
    title.textContent = clinic.name;

    const contact = document.createElement("p");
    const numbers = clinic.phone.match(/\d{3}-\d{3}-\d{4}/g) ?? [];
    for (const number of numbers) {
      if (contact.childNodes.length) contact.append(" or ");
      const link = document.createElement("a");
      link.href = "tel:+1" + number.replaceAll("-", "");
      link.textContent = number;
      contact.append(link);
    }
    if (!numbers.length) contact.textContent = clinic.phone;

    const use = document.createElement("button");
    use.type = "button";
    use.textContent = "Use this clinic in my worksheet";
    use.addEventListener("click", () => chooseClinic(clinic.name));
    card.append(title, contact, use);
    list.append(card);
  }
}

// Each line contains a county followed by its clinic names and phone numbers.
// Source: North Carolina Division of Public Health, safety-net dental directory.
const directoryText = `
Alamance|Alamance County Children's Dental Health Center~336-570-6415
Alexander|Alexander County Dental Clinic~828-632-9704
Alleghany|Alleghany County Health Department~336-372-5641
Anson|Anson County Health Department~704-694-5188
Ashe|Ashe County Health Department~866-257-5542
Avery|High Country Community Health~828-742-1018
Beaufort|Beaufort County Health Department~252-946-1902
Bertie|Bertie County Health Department~252-794-5322
Bladen|CommWell Health Dublin~877-935-5255
Brunswick|New Hope Clinic~910-457-6044|CommWell Health Ocean Isle Beach~877-935-5255|Miles of Smiles Mobile Dental Clinic~910-512-3113|ECU Community Service Learning Center~910-253-9000
Buncombe|ABCCM Medical Ministry~828-259-5339|Appalachian Mountain Health - Dental~828-676-3618|Dental Outreach Program and the ToothBus~828-213-1700|Western North Carolina Community Health Services~828-285-0622
Burke|Good Samaritan Clinic~828-439-9948|High Country Community Health~828-608-9062
Cabarrus|Cabarrus Health Alliance Dental Clinic and Mobile Van~704-920-1070|The Community Free Clinic~704-782-0650
Caldwell|Caldwell County Health Department~828-246-8525
Camden|Albemarle Regional Health Services~252-338-4400
Carteret|Miles of Smiles Dental Van of Carteret County Health Department~252-241-4492 or 252-222-7782
Caswell|Prospect Hill Community Dental Center~336-562-3123|Person Family Dental Center~336-694-5462
Catawba|Catawba County Health Department~828-695-5778|Cooperative Christian Ministries Dental Clinic~828-327-0979
Chatham|Moncure Community Health Center~919-542-1641|Siler City Community Health Center Dental Clinic~919-663-4401
Cherokee|Clay County Dental Program~828-837-1397|Appalachian Mountain Health - Murphy~828-837-8131
Chowan|Chowan County Health Department~252-482-6003
Clay|Clay County Dental Program~828-837-1397
Cleveland|Cleveland County Health Department~704-484-5260
Columbus|Columbus County Health Department Dental Clinic and Mobile Van~910-641-3914
Craven|Craven-Jones-Pamlico Smile Mobile Dental Clinic~252-670-8608|MERCI Clinic~252-633-1599
Cumberland|Cumberland County Health Department~910-433-3613|The Care Clinic~910-485-0555|Anderson Creek Dental Clinic~910-435-3194|Stedman Family Dental Center~910-483-3150
Currituck|Currituck County Health Department~252-232-2271
Dare|Dare County Health Department Mobile Van~252-475-1089
Davidson|Davidson Medical Ministries Clinic~336-243-7475|ECU Community Service Learning Center~336-236-0165
Davie|Storehouse for Jesus Dental Clinic~336-753-8080
Duplin|Faison Dental Service~910-267-0951
Durham|Durham County Health Department and Mobile Van~919-560-7680|Lincoln Community Health Center~919-956-4038
Edgecombe|Edgecombe County Health Department~252-641-1331
Forsyth|Cleveland Avenue Dental Center~336-703-3090|Rescue Mission Dental Clinic~No telephone|Community Care Center~336-723-7904
Franklin|Franklin County Health Department~919-496-8152
Gaston|Gaston Family Health Services Dental Clinic~704-853-5191|Gaston Family Health Services Pediatric Dental Clinic~704-874-0377
Gates|Gates County Health Department~252-357-1380
Graham|Graham County Health Department~828-479-7901
Granville|Carolina Fellows Family Dentistry dba Granville-Vance Public Health~919-693-8797
Greene|Greene County Dental Care~252-747-3846
Guilford|Guilford County Health Department~336-641-7733|Chandler Dental Clinic~336-641-3152
Halifax|Roanoke Rapids Dental Clinic~252-536-5880
Harnett|ECU Community Service Learning Center~910-814-4191
Haywood|Haywood County Health Department~828-452-6701
Henderson|Stokes Dental Center~828-692-4289|Volunteer Adult Dental Clinic~828-697-8422
Hertford|ECU Community Service Learning Center~252-332-1904
Hoke|First Health Dental Care Center~910-904-7450
Hyde|Hyde County Health Department~252-926-4399
Iredell|Mooresville-South Iredell Health Assistance Clinic~704-663-1992|Iredell County Health Department - Dental Health Services~704-878-5440|Statesville Family Dentistry~704-838-1108
Jackson|ECU Community Service Learning Center~828-586-1200|Cherokee Dental Clinic~828-497-7451
Johnston|CommWell Health Four Oaks~877-935-5255
Jones|Craven-Jones-Pamlico Smile Mobile Dental Clinic~252-670-8608
Lee|Helping Hand Clinic~919-776-4359
Lenoir|Kinston Community Health Center~252-522-9800
Lincoln|Lincoln Dental Services Inc.~704-735-2230
Macon|Macon County Health Department Molar Roller~828-349-2513|Macon County Health Department Adult Dental Clinic~828-349-2588
Madison|Madison County Health Department~828-649-3531
Martin|Martin-Tyrrell-Washington District Health Department~888-388-9208
McDowell|Rutherford-Polk-McDowell District Health Department~828-652-6811
Mecklenburg|Mecklenburg County Health Department Children's Dentistry~980-314-9600|Agape Dental Ministry~704-778-1204|Shelter Dental Clinic~704-334-3187|Carolinas Medical Center Dental Clinic~704-355-2165|Ada Jenkins Center Dental Van~704-896-0471
Mitchell|ECU Community Service Learning Center~828-765-0110|Toe River Project Access~828-766-1850
Montgomery|FirstHealth Dental Care Center~910-571-5700
Moore|FirstHealth Dental Care Center~910-692-5111|Moore Free Care Clinic~910-246-5333
Nash|Harvest Community Health Center~252-443-7744
New Hanover|MedNorth Health Center~910-343-0270|Miles of Smiles Mobile Dental Clinic~910-512-3113|St. Mary's Dental Clinic~910-763-8163
Northampton|Jackson Dental Center~252-536-5920
Onslow|Caring Community Dental Clinic~910-219-1339 or 910-455-5733
Orange|Carrboro Community Health Center~919-933-9087|Orange County Health Department~919-245-2435
Pamlico|Craven-Jones-Pamlico Smile Mobile Dental Clinic~252-670-8608
Pasquotank|ECU Community Service Learning Center~252-737-7250
Pender|Pender County Health Department~910-259-1503|Pender County Health Department Mobile Van~910-471-3250|CommWell Health Penderlea~877-935-5255
Perquimans|Perquimans County Health Department~252-426-2100
Person|Person Family Dental Center~336-599-9271
Pitt|Pitt County Health Department~252-902-2300|James D. Bernstein Community Health Center Dental Clinic~252-695-6355|Greenville Community Shelter Clinic~252-758-9244|ECU School of Dental Medicine Faculty/Student Practice~252-737-7235 or 252-737-7236
Polk|Collins Dental Center~828-894-3120
Randolph|MERCE Dental Clinic~336-610-7000|Randolph County Health Department Dental Clinic~336-318-6220
Richmond|Richmond County Health Department Dental Clinic~910-417-4933|Richmond Compassionate Care Free Clinic~910-410-9349
Robeson|ECU Community Service Learning Center~910-737-6457
Rockingham|Free Clinic of Rockingham County~336-349-3220|Rockingham County Health Department~336-342-8273
Rowan|Community Care Clinic~704-636-4523|Smile Center for Children~704-216-8777|Good Shepard Dental Clinic~704-636-7200
Rutherford|Rutherford Community Health Center~828-288-2881
Sampson|Clinton Dental Services~910-299-0991|CommWell Health - Newton Grove-Spivey's Corner~877-935-5255|CommWell Health Salemburg~877-935-5255
Scotland|Scotland County Health Department~910-277-2440
Stanly|Stanly County Health Department~704-986-3845
Stokes|Stokes Family Health Center~336-593-2400
Surry|Surry County Health Department~336-401-8508|Surry Medical Ministries Clinic~336-789-5058
Swain|Swain County Health Department~828-488-3198
Transylvania|Brevard Health Center~828-883-5550
Tyrrell|Martin-Tyrrell-Washington District Health Department~888-388-9208
Union|Union County Public Health~704-296-4800
Vance|Rural Health Group Dental at Henderson~252-536-5880|Carolina Fellows Family Dentistry dba Granville-Vance Public Health~919-693-8797
Wake|Wake County Human Services Dental Clinic~919-250-4610|Advance Community Health~919-833-3111
Warren|Warren County Health Department~252-257-1185
Washington|MTW Health Department Clinic~252-793-1850 or 888-388-9208
Watauga|High Country Community Health~828-262-4651
Wayne|Wayne County Health Department~919-731-1000
Wilkes|Wilkes Public Health Dental Clinic~336-903-9399|Wilkes Public Health Mobile Dental Clinic~336-903-9399
Wilson|Wilson Community Health Center Dental Clinic~252-243-9800
Yadkin|Wyo Dental Clinic~336-463-2073|Yadkin County Medical Clinic~336-679-4210
Yancey|Yancey County Health Department~828-682-6118
`;

const directory = new Map();
for (const line of directoryText.trim().split("\n")) {
  const [county, ...entries] = line.split("|");
  const clinics = entries.map(entry => {
    const [name, phone] = entry.split("~");
    return { name, phone };
  });
  directory.set(county, clinics);
}

for (const county of Array.from(directory.keys()).sort()) {
  el("county").add(new Option(county, county));
}

el("county").addEventListener("change", showClinics);
el("create").addEventListener("click", openWorksheet);
el("add-office").addEventListener("click", saveOffice);
el("print-plan").addEventListener("click", () => window.print());

el("budget").addEventListener("input", () => {
  if (amount("budget") !== null) el("cost").checked = true;
  if (!el("worksheet").hidden) showTopics();
  updateScript();
});

el("preferred-language").addEventListener("input", () => {
  if (languageNeeded()) el("language").checked = true;
  el("support").value = "unknown";
  if (!el("worksheet").hidden) showTopics();
  updateScript();
});

for (const id of ["cost", "language"]) {
  el(id).addEventListener("change", () => {
    if (!el("worksheet").hidden) openWorksheet();
    updateScript();
  });
}

el("exam-fee").addEventListener("input", updateEstimate);
el("xray-status").addEventListener("change", updateEstimate);
el("xray-fee").addEventListener("input", updateEstimate);

updateEstimate();
updateScript();
