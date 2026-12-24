/** The GM's windows: the list of triggers, and the editor for one of them. */
import { ANYONE, ART, CUT_INS, EFFECTS, MAX_ZOOM, MIN_ZOOM, MOD, PARTY, ROLLS, WHEN, WITH_ART, isFilePath, isVideo, normalizeTrigger, sizesFor } from "./rules.mjs";
import { defaultText, getTriggers, look, play } from "./main.mjs";
import { still } from "./stage.mjs";

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const t = (key, data) => data ? game.i18n.format(`TRIGGERED.${key}`, data) : game.i18n.localize(`TRIGGERED.${key}`);
const cap = s => s[0].toUpperCase() + s.slice(1);
const save = triggers => game.settings.set(MOD, "triggers", triggers);

/** Someone to stand in for "any player's character" when trying an effect out. */
function example(trigger) {
  const actor = game.actors.get(trigger.actorId) ?? canvas.tokens?.controlled[0]?.actor
    ?? game.users.find(u => !u.isGM && u.character)?.character ?? game.actors.find(a => a.hasPlayerOwner) ?? game.actors.contents[0];
  return { actor, token: canvas.ready ? actor?.getActiveTokens()[0] ?? canvas.tokens.controlled[0] : null };
}

function tryOut(trigger) {
  if ( game.settings.get(MOD, "show") === "off" ) return void ui.notifications.info(t("Warn.Off"));
  if ( ["frame", "screen", "token"].includes(trigger.effect) && !trigger.clip ) return void ui.notifications.warn(t("Warn.NoClip"));
  const who = example(trigger);
  if ( trigger.effect === "token" && !who.token ) return void ui.notifications.warn(t("Warn.NoToken"));
  play(trigger, who).then(ok => { if ( !ok && ["frame", "screen"].includes(trigger.effect) ) ui.notifications.warn(t("Warn.Clip")); });
}

export class TriggerList extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "triggered-list",
    classes: ["triggered-list"],
    window: { title: "TRIGGERED.List.Title", icon: "fa-solid fa-bolt", resizable: true },
    position: { width: 580, height: "auto" },
    actions: {
      add: () => new TriggerEditor(normalizeTrigger({}, () => foundry.utils.randomID())).render({ force: true }),
      edit: (_event, target) => { const trigger = find(target); if ( trigger ) new TriggerEditor(trigger).render({ force: true }); },
      play: (_event, target) => { const trigger = find(target); if ( trigger ) tryOut(trigger); },
      copy: async (_event, target) => {
        const all = getTriggers();
        const i = all.findIndex(x => x.id === idOf(target));
        if ( i < 0 ) return;
        all.splice(i + 1, 0, { ...all[i], id: foundry.utils.randomID() });
        await save(all);
      },
      remove: async (_event, target) => {
        const id = idOf(target);
        const trigger = find(target);
        if ( !trigger ) return;
        const { who, what } = describe(trigger);
        const content = document.createElement("p");
        content.textContent = t("List.RemoveAsk", { who, what });
        const ok = await DialogV2.confirm({ window: { title: "TRIGGERED.List.Remove" }, content: content.outerHTML });
        if ( ok ) await save(getTriggers().filter(x => x.id !== id));
      },
      toggle: async (_event, target) => {
        const id = idOf(target);
        await save(getTriggers().map(x => x.id === id ? { ...x, enabled: !x.enabled } : x));
      }
    }
  };

  static PARTS = { list: { template: `modules/${MOD}/templates/list.hbs`, scrollable: ["ul"] } };

  /** Redraw the window if it's open. */
  static refresh() { foundry.applications.instances.get("triggered-list")?.render(); }

  async _prepareContext() {
    return { triggers: getTriggers().map(x => ({ ...x, ...describe(x) })) };
  }
}

const idOf = target => target.closest("[data-id]")?.dataset.id;
const find = target => getTriggers().find(x => x.id === idOf(target));

/** A trigger in words, for the list. */
function describe(trigger) {
  const actor = game.actors.get(trigger.actorId);
  const who = actor?.name ?? t({ [PARTY]: "Who.Party", [ANYONE]: "Who.Anyone" }[trigger.actorId] ?? "Who.Gone");
  const when = trigger.when === "value" ? t("When.ValueShort", { value: trigger.value }) : t(`When.${cap(trigger.when)}`);
  const parts = [t(`Effect.${cap(trigger.effect)}`)];
  if ( trigger.effect === "none" ) parts.length = 0;
  if ( trigger.sound ) parts.push(t("List.Sound"));
  if ( trigger.macroId ) parts.push(game.macros.get(trigger.macroId)?.name ?? t("Who.MacroGone"));
  const list = new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(parts);
  return { who, what: `${when} (${t(`Rolls.${cap(trigger.rolls)}Short`)})`, does: list || t("List.Nothing"),
    img: actor?.img, icon: trigger.actorId === PARTY ? "fa-users" : trigger.actorId === ANYONE ? "fa-globe" : "fa-user-slash" };
}

const isZoom = event => !!event.target?.closest?.('[name="zoom"]');

export class TriggerEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  #trigger;
  /** The strip held still at the top of the window. */
  #still;
  constructor(trigger, options = {}) {
    super({ ...options, id: `triggered-editor-${trigger.id}` });
    this.#trigger = trigger;
  }

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["triggered-editor", "standard-form"],
    window: { title: "TRIGGERED.Editor.Title", icon: "fa-solid fa-bolt", contentClasses: ["standard-form"], resizable: true },
    position: { width: 720, height: "auto" },
    form: { closeOnSubmit: true, handler: TriggerEditor.#onSubmit },
    actions: {
      try: TriggerEditor.#onTry,
      reset: function() { this.#place(ART); }
    }
  };

  static PARTS = {
    preview: { template: `modules/${MOD}/templates/preview.hbs` },
    form: { template: `modules/${MOD}/templates/editor.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  async _prepareContext() {
    const trigger = this.#trigger;
    const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);
    const option = a => ({ id: a.id, name: a.name });
    const known = [PARTY, ANYONE].includes(trigger.actorId) || game.actors.has(trigger.actorId);
    const macroKnown = !trigger.macroId || game.macros.has(trigger.macroId);
    const choices = (list, prefix) => Object.fromEntries(list.map(k => [k, t(`${prefix}.${cap(k)}`)]));
    return {
      trigger, known, macroKnown,
      party: game.actors.filter(a => a.hasPlayerOwner).sort(byName).map(option),
      others: game.actors.filter(a => !a.hasPlayerOwner).sort(byName).map(option),
      macros: game.macros.contents.sort(byName).map(option),
      when: choices(WHEN, "When"),
      rolls: choices(ROLLS, "Rolls"),
      cutIns: choices(CUT_INS, "Effect"),
      otherEffects: choices(EFFECTS.filter(e => !CUT_INS.includes(e)), "Effect"),
      dnd5e: game.system.id === "dnd5e",
      buttons: [
        { type: "button", action: "try", icon: "fa-solid fa-play", label: "TRIGGERED.Editor.Try" },
        { type: "submit", icon: "fa-solid fa-floppy-disk", label: "TRIGGERED.Editor.Save" }
      ]
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.#still = still(this.element.querySelector(".tr-frame"));
    this.#arrange(this.#trigger.size);
    // Words, colour and zoom show in the preview while they're being changed, not only afterwards.
    this.element.addEventListener("input", event => {
      // A slider reports its value to the form only when it's let go.
      const slider = event.target.type === "range" ? event.target.closest("range-picker") : null;
      const now = slider ? { [slider.name]: Number(event.target.value) } : {};
      if ( isZoom(event) ) this.#still.arrange({ ...this.#where(), ...now });
      else this.#preview(now);
    });
    this.#listen(this.element.querySelector(".tr-frame"));
  }

  /** Draw the strip as the form has it now. */
  async #preview(change = {}) {
    const trigger = normalizeTrigger({ ...this.#read(), ...change });
    if ( !WITH_ART.includes(trigger.effect) ) return;
    // A half-typed path isn't worth asking the server for.
    if ( trigger.effect === "frame" && !(isFilePath(trigger.clip) && isVideo(trigger.clip)) ) trigger.clip = "";
    const who = example(trigger);
    const drawn = await this.#still.draw(look(trigger, who));
    if ( !drawn || !this.element ) return;
    const view = this.#still.view()?.element;
    this.element.querySelector(".tr-preview").classList.toggle("tr-artless", !view);
    this.element.querySelector(".tr-example").textContent = who.actor ? t("Editor.Example", { name: who.actor.name }) : "";
    if ( this.rendered ) this.setPosition({ height: "auto" });
  }

  /** Move or zoom the art, in the preview and in the form. */
  #place(change) {
    const now = { ...this.#where(), ...change };
    const placed = this.#still.arrange(now);
    if ( !placed ) return;
    const { artX, artY, zoom } = this.element.elements;
    artX.value = placed.artX.toFixed(2);
    artY.value = placed.artY.toFixed(2);
    if ( Number(zoom.value) !== placed.zoom ) zoom.value = placed.zoom;
  }

  #where() {
    const { artX, artY, zoom } = this.#read();
    return { artX, artY, zoom };
  }

  /** Drag to move, scroll to zoom, and the arrow, plus and minus keys for the same. */
  #listen(frame) {
    let last = null;
    const move = (dx, dy) => {
      const view = this.#still.view();
      if ( !view ) return;
      const { artX, artY } = this.#where();
      this.#place({ artX: artX - (dx / view.width * 100), artY: artY - (dy / view.height * 100) });
    };
    const zoom = by => {
      const now = Math.round(this.#where().zoom * 100);
      // At least one step, which a tenth more or less isn't when it's zoomed far out.
      const next = by > 1 ? Math.max(now + 1, Math.round(now * by)) : Math.min(now - 1, Math.round(now * by));
      this.#place({ zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next / 100)) });
    };
    frame.addEventListener("pointerdown", event => {
      if ( event.button !== 0 || !this.#still.view() ) return;
      event.preventDefault();
      frame.focus();
      frame.setPointerCapture(event.pointerId);
      last = { x: event.clientX, y: event.clientY };
    });
    frame.addEventListener("pointermove", event => {
      const view = last && this.#still.view();
      if ( !view ) return;
      move((event.clientX - last.x) / view.scale, (event.clientY - last.y) / view.scale);
      last = { x: event.clientX, y: event.clientY };
    });
    for ( const over of ["pointerup", "pointercancel"] ) frame.addEventListener(over, () => { last = null; });
    frame.addEventListener("wheel", event => {
      if ( !this.#still.view() ) return;
      event.preventDefault();
      if ( event.deltaY ) zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });
    frame.addEventListener("keydown", event => {
      const step = event.shiftKey ? 40 : 10;
      const keys = {
        ArrowLeft: () => move(-step, 0), ArrowRight: () => move(step, 0), ArrowUp: () => move(0, -step), ArrowDown: () => move(0, step),
        "+": () => zoom(1.1), "=": () => zoom(1.1), "-": () => zoom(1 / 1.1)
      };
      if ( !keys[event.key] ) return;
      event.preventDefault();
      // The arrow keys also pan the map.
      event.stopPropagation();
      keys[event.key]();
    });
  }

  _onChangeForm(formConfig, event) {
    super._onChangeForm(formConfig, event);
    // Zooming only moves the art. Drawing everything anew for each turn of the wheel would reload an animation's video.
    if ( isZoom(event) ) this.#place({});
    else this.#arrange();
  }

  /** Show only the fields that matter for the chosen roll and effect. */
  #arrange(size = this.element.elements.size.value) {
    const form = this.element;
    const { effect, when, value, showWords } = this.#read();
    const kind = CUT_INS.includes(effect) ? "cutin" : effect;
    for ( const e of form.querySelectorAll("[data-for]") ) e.hidden = !e.dataset.for.split(" ").includes(kind);
    form.querySelector("[data-value]").hidden = when !== "value";
    if ( !showWords ) form.querySelector("[data-words]").hidden = true;
    // Rip has no name on it.
    if ( effect === "rip" ) form.querySelector("[data-name]").hidden = true;
    const sizes = sizesFor(effect);
    form.elements.size.replaceChildren(...sizes.map(s => new Option(t(`Size.${cap(s)}`), s)));
    form.elements.size.value = sizes.includes(size) ? size : "medium";
    form.elements.text.placeholder = defaultText({ when, value }, value);
    if ( this.rendered ) this.setPosition({ height: "auto" });
    this.#preview();
  }

  /** The trigger as the form has it now. */
  #read() {
    const data = new foundry.applications.ux.FormDataExtended(this.element).object;
    return normalizeTrigger({ ...this.#trigger, ...data });
  }

  static #onTry() { tryOut(this.#read()); }

  static async #onSubmit() {
    const trigger = this.#read();
    const all = getTriggers();
    const i = all.findIndex(x => x.id === trigger.id);
    // The switch in the list may have been used while this window was open.
    if ( i >= 0 ) all[i] = { ...trigger, enabled: all[i].enabled };
    else all.push(trigger);
    await save(all);
  }
}
