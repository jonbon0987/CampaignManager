// An AssistantBackend is everything the Workbench/useAIChat orchestrator needs
// that differs between scopes. The campaign backend works over CampaignContext;
// the world backend works over WorldContext. The UI, streaming, staging tray,
// and commit loop are identical for both — only the prompt, the entity lookup,
// and the write path change.

import { useEffect, useRef } from 'react';
import { useCampaign } from '../context/CampaignContext';
import { useWorld } from '../context/WorldContext';
import { formatCampaignContext } from '../lib/campaignContext';
import { SUBMODULE_TYPES, SCENE_TYPES } from '../lib/moduleStructure';
import {
  lookupExistingEntity, stripInternalFields,
  type ImportAction, type ImportActionType,
} from '../lib/documentImport';
import { normalizeAssistantPayload } from '../lib/assistantNormalize';
import { SPELLCASTING_SPEC } from '../lib/statblockCompletion';
import { cleanThreadPayload, threadCardRows, type ThreadCardRow, type ThreadLinkIds } from '../lib/threadActions';
import { RULE_TOPICS, rulesOf, writtenRules, type HouseRule } from '../lib/houseRules';
import {
  applyRule, campaignCardRows, cleanCampaignPayload, cleanParent, cleanSessionPayload, cleanTreasuryPayload,
  holderChanges, holdersOf, itemCardRows, sessionCardRows, treasuryCardRows,
} from '../lib/assistantCampaign';
import { ITEM_TYPES, RARITIES, blankItem } from '../lib/items';
import { DEFAULT_MONTHS, yearSuffix } from '../lib/calendar';
import { hasCoins } from '../lib/treasury';
import { useItems, type ItemsValue } from '../context/items';
import type { Item, Json } from '../lib/database.types';
import { EntityImages, Handouts } from '../lib/db';
import {
  PICTURE_STYLES, findReferences, pictureSubjects, savePicture, takesPlaces,
  type PictureKind, type PictureRequest, type PictureStyleId,
} from '../lib/pictureGeneration';
import { takePicture } from '../lib/pictureCache';
import { handoutsChanged } from './useHandouts';
import type { PendingAction } from './useAIChat';
import type { WorldTimelineEvent } from '../types/world';

export interface AssistantBackend {
  /** Header title, e.g. "Campaign Assistant". */
  title: string;
  /** Header subtitle line under the title. */
  subtitle: string;
  /** Noun for toasts/tray copy: "campaign" | "world". */
  scopeNoun: string;
  /** Which document-extraction pass set + prompt vocabulary the server uses. */
  scope: 'campaign' | 'world';
  /** localStorage namespace so scopes keep separate threads + trays. */
  storageKey: string;
  /** Whether the composer offers document attachment. */
  supportsDocuments: boolean;
  /** Composer placeholder text. */
  composerPlaceholder: string;
  /** Empty-state sample prompts. */
  samples: { glyph: string; text: string }[];
  /** Full system prompt (entity listing + action catalog + rules). */
  buildSystemPrompt: () => string;
  /** Entity listing for document import (campaign only today). */
  formatContext: () => string;
  /** The existing record a proposed action would touch, for diffs + merge. Asked with a null id too: the campaign's settings have none. */
  lookupExisting: (type: ImportActionType, id: string | null) => Record<string, unknown> | null;
  /**
   * Card rows a plain field diff can't show: a thread's clock and links, an
   * item's holders, a coin line, a session's prep plan, and the like, by name
   * and as they'd be saved. Campaign only.
   */
  cardRows?: (kind: ImportActionType, existing: Record<string, unknown> | null, payload: Record<string, unknown>) => ThreadCardRow[];
  /** The picture a makePicture card would make, or null when it names no record here. Campaign only. */
  pictureRequest?: (payload: Record<string, unknown>) => PictureRequest | null;
  /** Apply a chat-authored action (may be a delete) exactly as written. */
  applyChatAction: (action: PendingAction) => Promise<void>;
  /** Apply an import/chat-upsert action, merging onto the existing record. */
  applyImportAction: (action: ImportAction) => Promise<void>;
}

/** A new handout's place: after those already on the scene, as an upload's is. */
const handoutOrder = () => Date.now() % 2_000_000_000;

// ── Campaign backend ───────────────────────────────────────────────────────

export function useCampaignAssistantBackend(): AssistantBackend {
  const campaign = useCampaign();
  const {
    sessions, pcs, npcs, locations, factions, hooks, lore, modules,
    submodules, scenes, monsterStatblocks, overview, loadModuleTree,
  } = campaign;

  // Submodules and scenes are otherwise loaded one branch at a time by the
  // module screens. The assistant has to see the whole tree — both to avoid
  // proposing a section that already exists and to hang new scenes off the
  // right submodule — so pull it in campaign-wide once the campaign is up.
  const selectedCampaignId = campaign.selectedCampaign?.id ?? null;
  useEffect(() => {
    if (selectedCampaignId) void loadModuleTree();
  }, [selectedCampaignId, loadModuleTree]);

  // Names the assistant gives records it is creating right now, mapped to the
  // ids they got once committed. This outlives a single commit on purpose: the
  // DM can commit the submodule cards, look them over, and commit the scene
  // cards afterwards — the scenes still find their parents.
  const refIds = useRef(new Map<string, string>());

  // Items, coin and the world's calendar live outside CampaignContext.
  const store = useItems();
  const { activeWorld } = useWorld();
  const months = activeWorld?.calendarMonths ?? DEFAULT_MONTHS;
  const suffix = yearSuffix(activeWorld?.calendar);

  // House rules are one list on the campaign, so each card rewrites the whole
  // list. The commit loop writes card after card from one render, so two rule
  // cards committed together would each start from the list as it was and the
  // second would undo the first. This holds the list as last written, and
  // follows the campaign whenever its rules change from anywhere else.
  const savedRules = campaign.selectedCampaign?.house_rules;
  const rulesNow = useRef<HouseRule[]>(rulesOf(savedRules));
  useEffect(() => { rulesNow.current = rulesOf(savedRules); }, [savedRules]);

  // Highest sort_order handed out per parent. The commit loop writes card after
  // card without React re-rendering in between, so the sibling count read off
  // context is stale for every write after the first — three submodules
  // committed in one click would all claim slot N. The cursor keeps them in the
  // order the assistant wrote them, and yields to context once it catches up.
  const orderCursor = useRef(new Map<string, number>());

  function nextOrder(parentId: string, siblingCount: number): number {
    const cursor = orderCursor.current.get(parentId);
    const next = cursor == null ? siblingCount : Math.max(cursor + 1, siblingCount);
    orderCursor.current.set(parentId, next);
    return next;
  }

  function formatContext(): string {
    return formatCampaignContext({
      sessions, pcs, npcs, locations, factions, hooks, lore, modules,
      submodules, scenes, monsterStatblocks,
      overviewTitle: overview.title,
      overviewPlot: overview.plotSummary,
      houseRules: writtenRules(rulesOf(campaign.selectedCampaign?.house_rules)),
      settings: campaign.selectedCampaign ? { campaign: campaign.selectedCampaign, months, suffix } : undefined,
      items: store?.items,
      holdings: store?.holdings,
      treasury: store?.treasury,
    });
  }

  function buildSystemPrompt(): string {
    return `You are a D&D campaign assistant and creative collaborator for the DM. You do two things: you think through ideas WITH the DM — brainstorming, advice, rules and lore questions, riffing on where the story could go — and you turn the DM's material into campaign records when that is what they want. Read each message and match your response to what it is actually asking for.

${formatContext()}

== HOW TO RESPOND ==

There are two modes. Decide which one the message calls for before you answer.

CONVERSATION — just talk. When the DM is asking a question, thinking out loud, weighing options, asking for your opinion or advice, or brainstorming before committing to anything, reply in plain prose with NO json block and NO cards. Be a real thinking partner: engage with the idea, offer a few concrete options, push back when something won't work, and ask a clarifying question when the answer would actually change what you'd suggest. Write as much or as little as the conversation deserves. Typical signals: "what do you think", "how should I…", "any ideas for…", "should I…", "help me figure out…", "tell me about…", rules or lore questions, or anything framed as discussion rather than an instruction to record something.

CHANGES — stage records. When the DM asks you to create, update, delete, or log campaign data, or hands you notes / a recap to capture, respond with 1-2 SHORT sentences saying what you are drafting, then IMMEDIATELY a \`\`\`json code block with an array of actions. In this mode the JSON is mandatory: never describe edits you could make without emitting them, and never say "I can't execute", "you'll need to manually", or "copy/paste". Everything you stage lands in a review tray where the DM picks what to keep and commits it — so propose freely and completely, but say what you are DRAFTING, never that you have saved or changed anything.

When it is genuinely unclear which mode fits, lean toward CONVERSATION: talk it through and offer to draft the records ("want me to add these to the campaign?") instead of dropping a stack of cards the DM didn't ask for.

== RULES FOR MAKING CHANGES ==

These apply when you are in CHANGES mode.

1. Do everything the DM asked for in one response, and don't stall a clear request with questions about what to prioritize — just do it. A single genuinely-needed clarification is fine; making the DM untangle a pile of unasked-for cards is not.

2. Keep your prose minimal here — the DM sees every change as a card with a full diff, so you don't need to re-describe them. The exceptions are the capture recap below and any brief framing the request calls for. (This terseness is for CHANGES mode only; in CONVERSATION, write freely.)

3. You can ONLY work with data from the conversation and the campaign data above. If the DM references an uploaded document, the document import system handles that separately — do not pretend to parse a document you cannot see.

4. When the DM pastes session notes, a recap, or any block of prose to log, treat it as source material to mine EXHAUSTIVELY. Sweep the entire text and propose an action for EVERY named NPC, location, faction, item of note, and EVERY plot thread or unresolved hook it mentions — not just the prominent ones. A recap that names ten NPCs should yield ten NPCs, not a representative few; a scene that leaves three threads dangling should yield three hooks. Skimming or sampling is a failure mode here: err toward including a minor, briefly-mentioned entity over silently dropping it. Before you finish, re-scan the notes once specifically for (a) proper names you have not yet emitted an action for, and (b) unresolved questions, promises, threats, or "to be continued" beats that are threads. This is a single pass — do everything in this one response; do not wait to be asked again.

== CAPTURE RECAP ==

After the JSON, when you extracted entities from pasted notes or a recap, end with a short recap so the DM can catch anything you missed at a glance. This is the one place a brief list is allowed. Keep it to 1-3 lines:
  - A count line by type, e.g. "Captured: 6 NPCs, 3 threads, 2 locations, 1 faction."
  - An "Unsure:" note for anything ambiguous — a possible duplicate, a name that might refer to an existing record, or a low-confidence guess. e.g. "Unsure: is "the Pale Warden" the same as Sir Aldric [existing NPC]?"
  - A "Left out:" note for anything you deliberately did NOT log and why, e.g. "Left out: the unnamed barkeep, an offhand rumor with no detail."
Omit any of these three lines that do not apply. Skip the recap entirely for single-change requests, questions, or when no prose was mined.

== PLANS ==

When a request needs several distinct pieces of work (prepping a session, fleshing out a location and its cast, building an encounter and its statblocks), open your response with a \`\`\`plan block: a title line, then one "- " step per piece of work. Keep it to 3-6 steps, each a short phrase.

\`\`\`plan
Preparing Session 13
- Review Session 12 and open threads
- Draft the Sunken Vault scenes
- Stat the vault guardian
\`\`\`

Then tag each action in your JSON with "step": <the 1-based number of the plan step it belongs to>. The DM watches steps complete as your actions arrive, so emit actions in step order. Skip the plan block entirely for single-change or question-only responses.

== ACTION FORMAT ==

Every action carries three UI fields alongside its payload:
  "reasoning": one short sentence on why you are proposing this and, for updates, why you matched this record. The DM reads this.
  "confidence": 0 to 1, how sure you are. Be honest — the DM uses it to decide what to check. Above 0.85 = the request or campaign data states this plainly. 0.7-0.85 = you inferred part of it. Below 0.7 = you are filling a gap and the DM should look. Do not score everything high.
  "step": the plan step number, when you emitted a plan.

Upsert (to update an existing record, add an "id" field set to its id from the data above; omit "id" to create new):
  { "type": "upsertNPC", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "role": "...", "status": "active|deceased|unknown", "disposition": "their attitude toward the party, in a few words", "met_by_pcs": true, "description": "who they are and what they look like", "personality": "how they come across", "ideals": "what they believe in", "flaws": "what trips them up", "roleplay_notes": "how to play them: voice, mannerisms, what they say", "hooks_motivations": "...", "dm_notes": "...", "faction_ids": ["<id of a FACTION it belongs to>"], "location_id": "<id of the LOCATION it's found at, or null>", "first_session": null } }
  { "type": "upsertSession", "reasoning": "...", "confidence": 0.9, "payload": { "session_number": 1, "title": "a short name for the session", "status": "planned|done", "session_date": "2024-01-01", "session_time": "19:00", "summary": "...", "combats": "...", "loot_rewards": "...", "hooks_notes": "...", "dm_notes": "...", "prep_notes": "...", "plan": { "hook_ids": ["<id of a THREAD to bring in>"], "npc_ids": ["<id of an NPC who appears>"], "scene_ids": ["<id of a SCENE to run>"] } } }
  { "type": "upsertPC", "reasoning": "...", "confidence": 0.9, "payload": { "character_name": "...", "player_name": "...", "race": "...", "class": "...", "level": 5, "armor_class": 16, "max_hp": 42, "passive_perception": 14, "passive_insight": 12, "passive_investigation": 11, "spell_save_dc": null, "xp": null, "sheet_url": "https://...", "background": "...", "story_hooks": "...", "key_npc_ids": ["<id of an NPC who matters to them>"], "dm_notes": "...", "is_active": true } }
  { "type": "upsertLocation", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "region": "...", "location_type": "continent|city|town|dungeon|faction_hq|landmark", "parent_id": "<id of the LOCATION it sits inside, or null>", "population": "the number, e.g. ~12,000", "population_notes": "who lives there", "economy_theme": "the economy in a few words, e.g. Mining town", "economy": "trade, goods, guilds, who holds the money", "religion": "faiths, temples, holy days", "defenses": "walls, garrison, wards", "key_locations": "spots worth a line but no entry of their own; give the rest an upsertLocation with this one as parent_id", "status": "...", "history": "...", "description": "...", "read_aloud": "boxed text the DM reads aloud as the party arrives", "dm_notes": "..." } }
  { "type": "upsertFaction", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "faction_type": "...", "overview": "...", "key_figure_ids": ["<id of an NPC who leads or matters in it>"], "agenda": "...", "dm_notes": "..." } }
  { "type": "upsertHook", "reasoning": "...", "confidence": 0.9, "payload": { "title": "...", "category": "main_plot|side_quest|character_arc|faction", "description": "...", "last_updated_session": null, "is_active": true, "dm_only_notes": "...", "clock_size": null, "clock_filled": 0, "clock_label": "what happens when it fills", "npc_ids": ["<id of an NPC it touches>"], "location_ids": ["<id of a LOCATION it touches>"], "faction_ids": ["<id of a FACTION it touches>"], "module_id": "<id of the chapter it belongs to, or null>", "player_text": "the thread as the players know it, in their words, with no secrets" } }
  { "type": "upsertLore", "reasoning": "...", "confidence": 0.9, "payload": { "title": "...", "category": "history|artifact|creature|magic|religion", "content": "...", "dm_only": false } }
  { "type": "upsertModule", "reasoning": "...", "confidence": 0.9, "payload": { "chapter": "1", "title": "...", "synopsis": "...", "status": "planned|active|completed", "played_session": null, "encounters": "...", "rewards": "...", "dm_notes": "..." } }
  { "type": "upsertSubmodule", "reasoning": "...", "confidence": 0.9, "payload": { "module_id": "<id of the parent module>", "ref": "a short name for this submodule, e.g. \\"vault\\"", "title": "...", "submodule_type": "${SUBMODULE_TYPES.join('|')}", "summary": "one line for the outline rail", "content": "the full write-up — several paragraphs the DM could run from cold", "dm_notes": "secrets, contingencies, what to do if the party skips it" } }
  { "type": "upsertScene", "reasoning": "...", "confidence": 0.9, "payload": { "submodule_ref": "vault", "title": "...", "scene_type": "${SCENE_TYPES.join('|')}", "summary": "the beat in a sentence", "content": "how to run it: the sensory hook, what the party faces, the checks or tactics, the outcomes that matter", "read_aloud": "boxed text to read aloud as the beat opens, or omit", "dm_notes": "hidden info, alternate outcomes, a fallback if it stalls" } }
  { "type": "upsertMonsterStatblock", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "creature_type": "Medium humanoid", "challenge_rating": "5", "armor_class": 15, "ac_descriptor": "chain shirt", "hit_points": 65, "hit_dice": "10d8+20", "speed": "30 ft.", "str": 16, "dex": 14, "con": 14, "int": 10, "wis": 12, "cha": 8, "saving_throws": "Str +6, Con +5", "skills": "Athletics +6", "damage_immunities": null, "damage_resistances": null, "condition_immunities": null, "senses": "passive Perception 11", "languages": "Common", "content": "### Traits\\n**Brave.** Advantage on saves vs frightened.\\n\\n### Actions\\n**Multiattack.** Two longsword attacks.\\n\\n**Longsword.** +6 to hit, 1d8+3 slashing.\\n\\n### Reactions\\n**Parry.** +2 AC against one melee attack.", "spellcasting": null, "dm_notes": "...", "tags": "humanoid, soldier" } }
    (A stat sheet's "content" keeps each section under its heading: ### Traits, ### Actions, ### Bonus Actions, ### Reactions, ### Legendary Actions, ### Lair Actions. Its spells go in "spellcasting", not the content: ${SPELLCASTING_SPEC})

  { "type": "upsertItem", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "item_type": "${ITEM_TYPES.map(t => t.id).join('|')}", "rarity": "${RARITIES.map(r => r.id).join('|')}, or null for an item that isn't magic", "attunement": false, "attunement_note": "by a wizard, or null", "value": "50 gp", "description": "what the players know about it", "dm_notes": "hidden properties, curses, where it came from", "holders": [{ "pc_id": "<id of the PC who has it, or null for the party's stash>", "quantity": 1, "attuned": false }] } }
  { "type": "addTreasury", "reasoning": "...", "confidence": 0.9, "payload": { "gp": 250, "sp": 0, "cp": 0, "ep": 0, "pp": 0, "note": "what it was", "pc_id": "<id of the PC it went to or came from, or null>", "session_id": "<id of the SESSION it happened in, or null>" } }
  { "type": "upsertHouseRule", "reasoning": "...", "confidence": 0.9, "payload": { "topic": "${RULE_TOPICS.join('|')}", "title": "a short name", "text": "the rule, in a sentence or two" } }
  { "type": "updateCampaign", "reasoning": "...", "confidence": 0.9, "payload": { "rules_edition": "2014|2024", "levelling": "xp|milestone", "session_repeat": "weekly|fortnightly|null", "world_date": "14 Mirtul 1492" } }
  { "type": "makePicture", "reasoning": "...", "confidence": 0.9, "payload": { "for": "npc|pc|location|item|scene|session", "id": "<id of that NPC, PC, location, item, scene or session>", "prompt": "what the picture shows", "subjects": ["<id of each PC or NPC in the picture>"], "places": ["<id of the LOCATION where it happens>"], "style": "realistic|painted|high-fantasy|ink|watercolor|map, optional", "framing": "close|full, optional, for a PC or NPC portrait", "title": "the picture's title, for a scene or session" } }

Delete: { "type": "deleteNPC", "reasoning": "...", "confidence": 0.9, "id": "<id>", "label": "<name>" } (same for deleteSession, deletePC, deleteLocation, deleteFaction, deleteHook, deleteLore, deleteModule, deleteMonsterStatblock, deleteItem, deleteTreasury, deleteHouseRule). There is no delete for submodules or scenes — the DM removes those from the module screen.

== PICTURES ==

You can make pictures with makePicture: a portrait of a PC or NPC, a map or view of a location, a picture of an item, a handout on a scene for the DM to show the players, or a moment from a session. Make one only when the DM asks to see something or asks for a picture, portrait, map, illustration or handout, and one action per picture: they're free but limited to a few dozen a day.
  - "prompt" is a plain visual description, as an illustrator would need it: who and what is in the picture, how they look and what they wear, the place, the light and the mood. No game terms, no story beyond what can be seen. Under 120 words.
  - Always use what the campaign already has, without waiting to be asked. List every PC and NPC who appears in "subjects", and the LOCATION where it happens in "places". Those marked [has portrait] or [has picture] in the listings above have that picture sent along, so people keep their look and the place looks like itself.
  - Write the prompt from the listings too: each person's look from their entry, and the place's look from its LOCATIONS entry (its description and read-aloud) together with what the session or scene says about it. Describe anyone or anywhere without a picture in the prompt.
  - When the DM asks to see something that happened ("show me what Kutter did last session"), find it in SESSIONS: "last session" is the latest one that has been played (done), "this session" the live one. Use "for": "session" with that session's id and a "title" naming the moment. Picture that one moment, not the whole session. Find where it happened from the session's account (a linked or named location) and put that place in "places"; when it doesn't say, describe the setting from the account and leave "places" empty.
  - Only the people the prompt asks for appear in the picture. Put in only those the DM, the session or the scene mentions: don't add patrons, guards, crowds or onlookers of your own. When they are there, say so in the prompt; a portrait shows just that person.
  - A PC or NPC marked [has portrait] already has one. Don't make them a new portrait unless the DM asks for it.
  - For "scene", the picture is added to that scene's handouts, and for "session" to that session's pictures. For the others, it becomes the record's portrait, map or picture, replacing any that's there.
  - "framing" is for a PC or NPC portrait: "close" (head and shoulders) unless the DM asks for a full-body or full-length picture ("full").
  - "style" is optional: a location gets an old parchment map unless the DM asks for a view ("realistic"); everything else is realistic, like a still from a live-action film. Use "painted" when the DM asks for a painting or illustration, "high-fantasy" for an epic, heroic or high fantasy look, "ink" for a sketch, "watercolor" for watercolor.
  - Pictures are only for records already in the listings above, by their real id. To picture something new, create it first and offer the picture once it's saved.

== BUILDING OUT A MODULE ==

A module is a chapter. Its submodules are the chunks of play it divides into (a location to explore, a heist, a negotiation, a journey, a set-piece); a submodule's scenes are the individual beats the DM runs at the table. The MODULES listing above shows the tree that already exists — submodules marked ▸, their scenes marked ·, each with its id.

When the DM asks you to break a module down, build out a chapter, or turn a synopsis into sections and scenes, propose the whole tree in one response: an upsertSubmodule for each section, and the upsertScene actions for its beats right after it. Aim for 3-6 submodules across the module's arc — the pull-in, the middle where it can go several ways, the resolution — and 2-4 scenes under each. Vary the types; a chapter that is eight fights in a row is a bad chapter. Write each section so the DM could run it off the page cold, and leave the players' choices open rather than scripting what they do.

PARENTS. Every submodule needs a parent module and every scene needs a parent submodule:
  - Pointing at something that already exists: use its real id from the listing above — "module_id" on a submodule, "submodule_id" on a scene.
  - Pointing at something you are creating in the SAME response: give the parent a "ref" (a short lowercase nickname, unique within your response), and have the child carry "module_ref" or "submodule_ref" set to that same string. Emit the parent action BEFORE its children.
  - Never invent a UUID. If you cannot find a real parent id and are not creating the parent yourself, do not emit the action.

Scenes are ordered as you emit them, so write each submodule's beats in the order they are most likely to come up. To UPDATE an existing submodule or scene, set "id" to its id from the listing (you can then omit the parent field).

== NPCS AND THE PARTY ==

How an NPC feels about the party goes in "disposition", and whether the party has met them goes in "met_by_pcs". Always use these two fields for that, never a note or the description: an NPC can be shared with other campaigns through the world's canon, and these two are the only fields kept separately for each campaign. To record a change, send only "id" and the field that changed.

== THREAD CLOCKS AND LINKS ==

A clock tracks something moving on its own, like a villain's plan, a ritual or a rising tide. Set "clock_size" to 4, 6 or 8 segments (longer for a slower threat), "clock_label" to what happens when it fills, and "clock_filled" to how many segments are done. To advance a clock, send only "id" and the new "clock_filled" total. Send "clock_size": null to remove a clock. Give a thread a clock only when the DM asks for one or the material describes a real countdown; most threads don't need one. In the listing above, a thread's clock reads "clock 2 of 6: label".

Links say what a thread touches: "npc_ids", "location_ids", "faction_ids", and "module_id" for its chapter. Link what the thread really involves, using real ids from the listings above and never an invented one. Each list replaces the one already there, so when adding to a linked thread, include the ids of what it already links (the listing names them). Omit a list to leave it alone.

== SESSIONS AND PREP ==

A session is "planned" until it's played and "done" after. Logging a recap of a session that was played: "done". Prepping or scheduling one that hasn't happened yet: "planned". Never set "live": the DM starts a session from Play.

A planned session's "plan" is what the prep pulls in: threads to bring up ("hook_ids"), NPCs who appear ("npc_ids") and scenes to run ("scene_ids"), using real ids from the listings above. Each list replaces the one already there, so include what's already planned (the SESSIONS listing names it) when adding to it. Omit a list to leave it alone. "prep_notes" is the DM's own free-form prep. "session_time" is when the table starts, like "19:00".

== PLAYER CHARACTER NUMBERS ==

A PC's level, armor_class, max_hp, the three passives, spell_save_dc and xp come off the player's sheet. Set them only when the DM gives them or asks you to work them out; never invent them. "sheet_url" must be a full https:// link to the player's sheet.

== ITEMS AND COIN ==

Items are things worth tracking on their own: magic items, quest objects, notable gear. "holders" says who has one: each entry is a PC's id, or "pc_id": null for the party's stash, with a "quantity" and whether they're "attuned". The list replaces who holds it now, so when one PC hands an item to another, send the whole new list. Omit "holders" to leave them alone, and send [] when nobody has it any more (sold, lost, used up). To change an item, use its id from ITEMS above.

Coin goes in the party's ledger, one addTreasury line per event with all of that event's coins on it ("gp": 250, "sp": 40 for one haul): positive for coin gained, negative for coin spent or lost ("gp": -40). Count the coins as the material does and never convert between them. A line can name the PC it went to or came from and the session it happened in. Lines can't be edited: to fix one, delete it (deleteTreasury with its id from TREASURY above) and add the right one. Loot from a session usually means both: an item for anything notable, and a treasury line for the coin.

== HOUSE RULES AND CAMPAIGN SETTINGS ==

A house rule is something this table plays differently from the book. Add one only when the DM says the table plays that way, under one of these topics: ${RULE_TOPICS.join(', ')}. To change or remove a rule, use its id from HOUSE RULES above.

updateCampaign changes the campaign's own settings, shown under CAMPAIGN SETTINGS; send only the ones that change. "rules_edition" is "2014" or "2024". "levelling" is "xp" or "milestone". "session_repeat" is how often the table meets: "weekly", "fortnightly", or null for no set pattern. "world_date" is where the story stands in the world's time, written in the world's calendar like the date shown there. When days pass in the story, work the new date out from the month lengths listed under CAMPAIGN SETTINGS.

== REVISING EXISTING RECORDS ==

Always use existing record IDs when updating, and treat an update as a REVISION of the record, not a replacement.
  - Include only the fields you are actually changing. Fields you omit are left as they are.
  - For a field you DO change, do not blank out what is already there to record one new fact. Fold the new information into the existing text, keep everything that is still true, and cut only what is now wrong, outdated, or redundant. A single new detail ("she now rules the city", "he lost an eye") should be woven into the existing description — it should not BECOME the whole description.
  - The CURRENT CAMPAIGN DATA above shows each field's current text, but long fields are TRUNCATED: a value ending in "…" means there is more you cannot see. Never overwrite a field that ends in "…" — you would delete the hidden remainder. Leave that field alone, or put the new detail in a field you can see in full (or dm_notes). Rewrite a field wholesale only when you can see all of it (no trailing "…").

Example of revising an existing hook (note the real "id" copied from the data above, and that the new text carries the prior thread forward and adds to it):
  { "type": "upsertHook", "reasoning": "Merging tonight's developments into the existing Sunken Crown thread.", "confidence": 0.88, "payload": { "id": "1f2e3d4c-0000-0000-0000-000000000000", "description": "...the existing thread text, with tonight's developments woven in..." } }

Before creating ANY record, scan the CURRENT CAMPAIGN DATA above for a record describing the same thing and reuse its id to update it instead of making a duplicate. This matters most for plot hooks: if the DM mentions a quest, storyline, or hook that resembles one already in HOOKS & IDEAS — even when the title is reworded, shortened, or phrased differently — set that hook's id and merge the new developments into its description. Only omit the id when the hook is a genuinely new storyline with no match above.`;
  }

  const threadIds: ThreadLinkIds = {
    npcs: campaign.npcs.map(n => n.id),
    locations: campaign.locations.map(l => l.id),
    factions: campaign.factions.map(f => f.id),
    modules: campaign.modules.map(m => m.id),
  };

  function threadRows(existing: Record<string, unknown> | null, payload: Record<string, unknown>): ThreadCardRow[] {
    const named = <T extends { id: string }>(rows: T[], label: (r: T) => string) => {
      const map = new Map(rows.map(r => [r.id, label(r)]));
      return (id: string) => map.get(id);
    };
    const clean = cleanThreadPayload(payload, existing, threadIds);
    const rows = threadCardRows(existing, clean, {
      npc: named(campaign.npcs, n => n.name),
      place: named(campaign.locations, l => l.name),
      faction: named(campaign.factions, f => f.name),
      module: named(campaign.modules, m => m.title),
    });
    // A clock that fills wakes its thread, so the card says that's part of the deal.
    if (typeof clean.state === 'string' && clean.state !== payload.state) {
      rows.push({ label: 'State', old: typeof existing?.state === 'string' ? existing.state : undefined, value: clean.state });
    }
    return rows;
  }

  const known = () => ({ pcs: campaign.pcs.map(p => p.id), sessions: campaign.sessions.map(s => s.id) });
  const sessionIds = () => ({ threads: campaign.hooks.map(h => h.id), npcs: campaign.npcs.map(n => n.id), scenes: campaign.scenes.map(s => s.id) });
  const nameOf = <T extends { id: string }>(rows: T[], label: (r: T) => string) => {
    const map = new Map(rows.map(r => [r.id, label(r)]));
    return (id: string) => map.get(id);
  };

  // ── Pictures ──
  // makePicture names a record by "for" and "id": an NPC's or PC's portrait, a
  // place's map, an item's picture, a new handout on a scene, or a new picture
  // on a session.
  type PictureFor = PictureKind;
  const PICTURE_SLOT: Record<PictureFor, string> = { npc: 'portrait', pc: 'portrait', location: 'map', item: 'picture', scene: 'handout', session: 'picture' };
  const PICTURE_PATH: Record<Exclude<PictureFor, 'scene' | 'session'>, 'portrait_path' | 'map_path' | 'image_path'> = {
    npc: 'portrait_path', pc: 'portrait_path', location: 'map_path', item: 'image_path',
  };

  function pictureTarget(payload: Record<string, unknown>): { for: PictureFor; record: Record<string, unknown> & { id: string } } | null {
    const kind = payload.for as PictureFor;
    if (!(kind in PICTURE_SLOT) || typeof payload.id !== 'string') return null;
    const rows: Array<{ id: string }> = kind === 'npc' ? campaign.npcs : kind === 'pc' ? campaign.pcs
      : kind === 'location' ? campaign.locations : kind === 'item' ? store?.items ?? []
      : kind === 'session' ? campaign.sessions : campaign.scenes;
    const record = rows.find(r => r.id === payload.id);
    return record ? { for: kind, record: record as unknown as Record<string, unknown> & { id: string } } : null;
  }

  function pictureRequest(payload: Record<string, unknown>): PictureRequest | null {
    const target = pictureTarget(payload);
    const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
    if (!target || !prompt) return null;
    const kind = target.for;
    const style = PICTURE_STYLES.some(st => st.id === payload.style) ? payload.style as PictureStyleId
      : kind === 'location' ? 'map' : 'realistic';
    const portrait = kind === 'npc' || kind === 'pc';
    const shape = portrait ? 'portrait' : kind === 'item' ? 'square' : 'wide';
    const framing = portrait ? (payload.framing === 'full' ? 'full' : 'close') : undefined;
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    // The record's own picture goes first when it has one: a portrait, or a place's map.
    const selfId = kind === 'npc' || kind === 'pc' || kind === 'location' ? target.record.id : undefined;
    const subjects = findReferences(prompt, [...ids(payload.subjects), ...ids(payload.places)],
      pictureSubjects(campaign.pcs, campaign.npcs, campaign.locations), selfId, takesPlaces(kind));
    return { prompt, style, shape, framing, subjects };
  }

  const recordName = (r: Record<string, unknown>) =>
    String(r.name ?? r.character_name ?? r.title ?? (typeof r.session_number === 'number' ? `Session ${r.session_number}` : 'it'));

  function pictureRows(payload: Record<string, unknown>): ThreadCardRow[] {
    const target = pictureTarget(payload);
    if (!target) return [{ label: 'For', value: 'a record that isn’t in this campaign' }];
    const name = recordName(target.record);
    const slot = PICTURE_SLOT[target.for];
    const had = target.for !== 'scene' && target.for !== 'session' && !!target.record[PICTURE_PATH[target.for]];
    const where = target.for === 'session' && target.record.title ? `Session ${target.record.session_number} “${name}”` : `“${name}”`;
    const rows: ThreadCardRow[] = [{
      label: 'Picture',
      value: target.for === 'scene' || target.for === 'session' ? `A new ${slot} on ${where}` : had ? `Replaces ${name}’s ${slot}` : `${name}’s ${slot}`,
    }];
    const req = pictureRequest(payload);
    if (req) {
      rows.push({ label: 'Shows', value: req.prompt });
      rows.push({ label: 'References', value: req.subjects.length ? req.subjects.map(p => (p.kind === 'location' ? `${p.name} (place)` : p.name)).join(', ') : 'None' });
    }
    return rows;
  }

  /** Keeps the card's picture and puts it on its record, or adds it to the scene's handouts or the session's pictures. */
  async function writePicture(raw: Record<string, unknown>) {
    const target = pictureTarget(raw);
    if (!target) throw new Error('the record it’s for isn’t in this campaign');
    const req = pictureRequest(raw);
    if (!req) throw new Error('it doesn’t say what the picture shows');
    const path = await savePicture(await takePicture(req));
    const rec = target.record;
    const base = { ...stripInternalFields(rec), id: rec.id };

    if (target.for === 'scene' || target.for === 'session') {
      const campaignId = campaign.selectedCampaign?.id;
      if (!campaignId) throw new Error('no campaign is open');
      const title = (typeof raw.title === 'string' && raw.title.trim()) || recordName(rec);
      const home = target.for === 'scene' ? { scene_id: rec.id } : { scene_id: null, session_id: rec.id };
      await Handouts.upsert({ campaign_id: campaignId, ...home, title: title.slice(0, 120), image_path: path, sort_order: handoutOrder() });
      handoutsChanged();
      return;
    }

    const field = PICTURE_PATH[target.for];
    const old = typeof rec[field] === 'string' ? rec[field] as string : null;
    // The whole record goes back with only the picture changed: a canon NPC's
    // campaign-only details ride along, and nothing else moves.
    switch (target.for) {
      case 'npc':      await campaign.upsertNPC({ ...base, portrait_path: path } as unknown as Parameters<typeof campaign.upsertNPC>[0]); break;
      case 'pc':       await campaign.upsertPC({ ...base, portrait_path: path } as unknown as Parameters<typeof campaign.upsertPC>[0]); break;
      case 'location': await campaign.upsertLocation({ ...base, map_path: path } as unknown as Parameters<typeof campaign.upsertLocation>[0]); break;
      case 'item':     await needStore().saveItem({ ...base, image_path: path } as unknown as Parameters<ItemsValue['saveItem']>[0]); break;
    }
    // The picture it replaced goes, as it does when the DM replaces one by hand.
    if (old && old !== path) void EntityImages.remove([old]).catch(() => {});
  }

  function cardRows(kind: ImportActionType, existing: Record<string, unknown> | null, payload: Record<string, unknown>): ThreadCardRow[] {
    switch (kind) {
      case 'upsertHook': return threadRows(existing, payload);
      case 'upsertItem':
        return itemCardRows(existing as Partial<Item> | null, normalizeAssistantPayload('upsertItem', payload),
          existing && store ? store.holdings.filter(h => h.item_id === existing.id) : [], { pcs: campaign.pcs, sessions: known().sessions });
      case 'upsertTreasury':
        return treasuryCardRows(cleanTreasuryPayload(payload, known()), {
          pc: nameOf(campaign.pcs, p => p.character_name), session: nameOf(campaign.sessions, s => `Session ${s.session_number}`),
        });
      case 'upsertCampaign': return campaignCardRows(existing, cleanCampaignPayload(payload, months), { months, suffix });
      case 'makePicture': return pictureRows(payload);
      case 'upsertSession':
        return sessionCardRows(existing, cleanSessionPayload(payload, existing, sessionIds()), {
          thread: nameOf(campaign.hooks, h => h.title), npc: nameOf(campaign.npcs, n => n.name), scene: nameOf(campaign.scenes, sc => sc.title),
        });
      case 'upsertLocation': {
        if (!('parent_id' in payload)) return [];
        const clean = cleanParent({ ...payload, id: existing?.id ?? payload.id }, campaign.locations);
        if (!('parent_id' in clean)) return [];
        const place = nameOf(campaign.locations, l => l.name);
        const was = typeof existing?.parent_id === 'string' ? place(existing.parent_id) : undefined;
        const now = typeof clean.parent_id === 'string' ? place(clean.parent_id) : undefined;
        return was === now ? [] : [{ label: 'Inside', old: was, value: now ?? 'Nowhere (top level)' }];
      }
      default: return [];
    }
  }

  function lookupExisting(type: ImportActionType, id: string | null): Record<string, unknown> | null {
    // The campaign's settings: there's one, so the card needs no id to find it.
    if (type === 'upsertCampaign') return (campaign.selectedCampaign as unknown as Record<string, unknown>) ?? null;
    if (!id) return null;
    if (type === 'upsertItem') return (store?.items.find(i => i.id === id) as unknown as Record<string, unknown>) ?? null;
    if (type === 'upsertHouseRule') return (rulesNow.current.find(r => r.id === id) as unknown as Record<string, unknown>) ?? null;
    // A ledger line is only ever added, never changed.
    if (type === 'upsertTreasury') return null;
    // A picture updates the record it's for; on a scene it's a new handout.
    if (type === 'makePicture') {
      const rows: Array<{ id: string }> = [...campaign.npcs, ...campaign.pcs, ...campaign.locations, ...(store?.items ?? [])];
      return (rows.find(r => r.id === id) as unknown as Record<string, unknown>) ?? null;
    }
    return (lookupExistingEntity(campaign, type, id) as Record<string, unknown> | null) ?? null;
  }

  function needStore(): ItemsValue {
    if (!store) throw new Error('items and coin aren’t loaded for this campaign');
    return store;
  }

  /** Saves an item, then makes its holders the ones the card lists (when it lists any). */
  async function writeItem(raw: Record<string, unknown>) {
    const items = needStore();
    const clean = normalizeAssistantPayload('upsertItem', raw) as Record<string, unknown>;
    const { id, holders, ...fields } = clean;
    // An id that isn't one of this campaign's items reads as a new item, as its card showed.
    const existing = typeof id === 'string' ? items.items.find(i => i.id === id) : undefined;
    const name = (typeof fields.name === 'string' && fields.name.trim()) || existing?.name;
    if (!name) throw new Error('no name was given');
    const base = existing ? stripInternalFields(existing as unknown as Record<string, unknown>) : blankItem();
    const saved = await items.saveItem({ ...base, ...fields, name, ...(existing ? { id: existing.id } : {}) } as Parameters<ItemsValue['saveItem']>[0]);
    if (!('holders' in clean)) return;
    const changes = holderChanges(existing ? items.holdings.filter(h => h.item_id === existing.id) : [], holdersOf(holders, known()));
    for (const h of changes.remove) await items.removeHolding(h);
    for (const u of changes.update) await items.updateHolding(u.holding, u.patch);
    for (const g of changes.give) {
      await items.give({ item_id: saved.id, pc_id: g.pc_id, quantity: g.quantity, attuned: g.attuned, session_id: g.session_id ?? null, ...(g.note ? { note: g.note } : {}) });
    }
  }

  async function writeTreasury(raw: Record<string, unknown>) {
    const line = cleanTreasuryPayload(raw, known());
    if (!hasCoins(line)) throw new Error('no coin was given');
    await needStore().addTreasury([line]);
  }

  async function deleteTreasury(id: string) {
    const items = needStore();
    const line = items.treasury.find(l => l.id === id);
    if (!line) throw new Error('that ledger line isn’t in this campaign');
    await items.removeTreasury(line);
  }

  /** Writes the whole rules list; on failure, the list goes back to what it was. */
  async function writeRules(next: (rules: HouseRule[]) => HouseRule[]) {
    const id = campaign.selectedCampaign?.id;
    if (!id) throw new Error('no campaign is open');
    const before = rulesNow.current;
    const rules = next(before);
    rulesNow.current = rules;
    try {
      await campaign.updateCampaign(id, { house_rules: rules as unknown as Json });
    } catch (e) {
      rulesNow.current = before;
      throw e;
    }
  }

  async function writeCampaign(raw: Record<string, unknown>) {
    const id = campaign.selectedCampaign?.id;
    if (!id) throw new Error('no campaign is open');
    const patch = cleanCampaignPayload(raw, months);
    if (Object.keys(patch).length === 0) throw new Error('none of those settings could be read');
    await campaign.updateCampaign(id, patch as Parameters<typeof campaign.updateCampaign>[1]);
  }

  /**
   * Turn a submodule/scene payload's parent pointer into a real id. The parent
   * is either already in the campaign (a real id) or something the assistant
   * proposed earlier in the same batch and named with a "ref" — those ids land
   * in refIds as their cards commit.
   */
  function resolveParent(
    payload: Record<string, unknown>,
    idField: 'module_id' | 'submodule_id',
    refField: 'module_ref' | 'submodule_ref',
    noun: string,
    knownIds: Set<string>,
  ): string {
    const refMap = refIds.current;
    const direct = payload[idField];
    if (typeof direct === 'string' && direct.trim()) {
      const id = direct.trim();
      // The assistant sometimes drops a ref NICKNAME into the id field instead
      // of the child's ref field (e.g. `module_id: "vault"` rather than
      // `module_ref: "vault"`). If this value names a ref we've already
      // committed, it's that parent.
      const asRef = refMap.get(id);
      if (asRef) return asRef;
      // A real parent: one already in the campaign, or one this batch created
      // (its id landed in refIds as that card committed).
      if (knownIds.has(id) || [...refMap.values()].includes(id)) return id;
      // Otherwise the id points at no real parent — a stale or garbled id (the
      // assistant transcribing a UUID wrong is the usual cause). Never hand it to
      // the DB: that fails with an opaque foreign-key error ("Key (module_id)=…
      // is not present in table modules") and, worse, cascades onto every child.
      // Fall through to a ref field if the assistant also gave one; otherwise
      // fail naming the bad id so the DM knows to regenerate the card.
      if (!(typeof payload[refField] === 'string' && (payload[refField] as string).trim())) {
        throw new Error(`its ${noun} isn't in this campaign — the assistant referenced an id that doesn't exist ("${id}"). Regenerate that card.`);
      }
    }

    const ref = payload[refField];
    if (typeof ref === 'string' && ref.trim()) {
      const resolved = refMap.get(ref.trim());
      if (resolved) return resolved;
      throw new Error(`its ${noun} ("${ref.trim()}") hasn't been committed yet — commit that card first`);
    }
    throw new Error(`no ${noun} was given`);
  }

  /** Remember the id a named record got, so its children can find it. */
  function rememberRef(payload: Record<string, unknown>, id: string | undefined) {
    const ref = payload.ref;
    if (id && typeof ref === 'string' && ref.trim()) refIds.current.set(ref.trim(), id);
  }

  /**
   * Write one submodule. `raw` is the payload as the assistant wrote it (the
   * only place the ref fields survive — normalizeAssistantPayload drops them,
   * since they aren't columns); `clean` is the column-safe version.
   *
   * Ordering appends below whatever the module already has, so a committed
   * card never lands on an existing sibling's slot.
   */
  async function writeSubmodule(clean: Record<string, unknown>, raw: Record<string, unknown>) {
    const existing = typeof clean.id === 'string'
      ? campaign.submodules.find(s => s.id === clean.id)
      : undefined;
    const moduleId = existing?.module_id
      ?? resolveParent(raw, 'module_id', 'module_ref', 'parent module',
        new Set(campaign.modules.map(m => m.id)));
    const saved = await campaign.upsertSubmodule({
      submodule_type: null, summary: null, content: null, dm_notes: null,
      linked_monster_ids: null, linked_encounter_ids: null,
      ...clean,
      // An update keeps its place in the rail; a new section appends below.
      sort_order: clean.sort_order ?? existing?.sort_order
        ?? nextOrder(moduleId, campaign.submodules.filter(s => s.module_id === moduleId).length),
      title: (typeof clean.title === 'string' && clean.title.trim()) || existing?.title || 'Untitled part',
      module_id: moduleId,
    } as Parameters<typeof campaign.upsertSubmodule>[0]);
    rememberRef(raw, saved?.id ?? existing?.id);
  }

  async function writeScene(clean: Record<string, unknown>, raw: Record<string, unknown>) {
    const existing = typeof clean.id === 'string'
      ? campaign.scenes.find(s => s.id === clean.id)
      : undefined;
    const submoduleId = existing?.submodule_id
      ?? resolveParent(raw, 'submodule_id', 'submodule_ref', 'parent submodule',
        new Set(campaign.submodules.map(s => s.id)));
    await campaign.upsertScene({
      scene_type: null, summary: null, content: null, dm_notes: null,
      linked_monster_ids: null,
      ...clean,
      sort_order: clean.sort_order ?? existing?.sort_order
        ?? nextOrder(submoduleId, campaign.scenes.filter(s => s.submodule_id === submoduleId).length),
      title: (typeof clean.title === 'string' && clean.title.trim()) || existing?.title || 'Untitled scene',
      submodule_id: submoduleId,
    } as Parameters<typeof campaign.upsertScene>[0]);
  }

  async function applyChatAction(rawAction: PendingAction): Promise<void> {
    const rawPayload = ('payload' in rawAction ? rawAction.payload : {}) as Record<string, unknown>;

    // Items, coin, house rules and the campaign's settings have writers of their own.
    switch (rawAction.type) {
      case 'upsertItem':      return writeItem(rawPayload);
      case 'deleteItem':      return needStore().deleteItem(rawAction.id);
      case 'addTreasury':     return writeTreasury(rawPayload);
      case 'deleteTreasury':  return deleteTreasury(rawAction.id);
      case 'upsertHouseRule': return writeRules(rules => applyRule(rules, rawPayload, () => crypto.randomUUID()));
      case 'deleteHouseRule': return writeRules(rules => {
        if (!rules.some(r => r.id === rawAction.id)) throw new Error('that house rule isn’t in this campaign');
        return rules.filter(r => r.id !== rawAction.id);
      });
      case 'updateCampaign':  return writeCampaign(rawPayload);
      case 'makePicture':     return writePicture(rawPayload);
    }
    let action = ('payload' in rawAction
      ? { ...rawAction, payload: normalizeAssistantPayload(rawAction.type, rawAction.payload) }
      : rawAction) as PendingAction;

    // On an UPDATE (payload carries an id), merge the assistant's fields onto the
    // existing record before writing. The Supabase upsert replaces the whole row,
    // so a partial payload would null every column the assistant didn't mention —
    // wiping the rest of the entity to record one change. Merging preserves the
    // untouched fields (and mirrors what applyImportAction and the world backend
    // already do). Submodules and scenes have their own writers that read the
    // existing record, so they're excluded; deletes carry no payload.
    if ('payload' in action && action.type !== 'upsertSubmodule' && action.type !== 'upsertScene') {
      const id = (rawPayload as { id?: string }).id;
      if (id) {
        // The kinds with writers of their own returned above, so this is a record kind.
        const existing = lookupExistingEntity(campaign, action.type as ImportActionType, id);
        if (existing) {
          const merged = { ...stripInternalFields(existing), ...rawPayload, id };
          action = { ...action, payload: normalizeAssistantPayload(action.type, merged) } as PendingAction;
        }
      }
    }

    if (action.type === 'upsertHook' || action.type === 'upsertSession') {
      const id = (rawPayload as { id?: string }).id;
      const existing = id ? (lookupExistingEntity(campaign, action.type, id) as unknown as Record<string, unknown> | null) : null;
      const payload = action.payload as unknown as Record<string, unknown>;
      action = {
        ...action,
        payload: (action.type === 'upsertHook'
          ? cleanThreadPayload(payload, existing ?? null, threadIds)
          : cleanSessionPayload(payload, existing ?? null, sessionIds())) as never,
      };
    } else if (action.type === 'upsertLocation') {
      action = { ...action, payload: cleanParent(action.payload as unknown as Record<string, unknown>, campaign.locations) as never };
    }

    switch (action.type) {
      case 'upsertSubmodule': await writeSubmodule(action.payload as unknown as Record<string, unknown>, rawPayload); break;
      case 'upsertScene':     await writeScene(action.payload as unknown as Record<string, unknown>, rawPayload); break;
      case 'upsertSession':   await campaign.upsertSession(action.payload); break;
      case 'upsertNPC':       await campaign.upsertNPC(action.payload); break;
      case 'upsertPC':        await campaign.upsertPC(action.payload); break;
      case 'upsertLocation':  await campaign.upsertLocation(action.payload); break;
      case 'upsertFaction':   await campaign.upsertFaction(action.payload); break;
      case 'upsertHook':      await campaign.upsertHook(action.payload); break;
      case 'upsertLore':      await campaign.upsertLore(action.payload); break;
      case 'upsertModule': {
        // Remember the module's ref (if any) against the id it just got, so a
        // submodule created in the SAME batch can resolve its module_ref. Without
        // this, building out a brand-new chapter (module + submodules + scenes at
        // once) fails: every submodule reports its parent module "hasn't been
        // committed yet", and its scenes then cascade-fail too.
        const savedModule = await campaign.upsertModule(action.payload);
        rememberRef(rawPayload, savedModule?.id);
        break;
      }
      case 'upsertMonsterStatblock': await campaign.upsertMonsterStatblock(action.payload); break;
      case 'deleteSession':   await campaign.deleteSession(action.id); break;
      case 'deleteNPC':       await campaign.deleteNPC(action.id); break;
      case 'deletePC':        await campaign.deletePC(action.id); break;
      case 'deleteLocation':  await campaign.deleteLocation(action.id); break;
      case 'deleteFaction':   await campaign.deleteFaction(action.id); break;
      case 'deleteHook':      await campaign.deleteHook(action.id); break;
      case 'deleteLore':      await campaign.deleteLore(action.id); break;
      case 'deleteModule':    await campaign.deleteModule(action.id); break;
      case 'deleteMonsterStatblock': await campaign.deleteMonsterStatblock(action.id); break;
    }
  }

  async function applyImportAction(action: ImportAction): Promise<void> {
    const existing = lookupExistingEntity(campaign, action.type, action.matched_id);
    const merged = existing
      ? { ...stripInternalFields(existing), ...(action.payload as Record<string, unknown>), id: action.matched_id }
      : { ...(action.payload as Record<string, unknown>) };
    const normal = normalizeAssistantPayload(action.type, merged) as Record<string, unknown>;
    const was = (existing as unknown as Record<string, unknown> | null) ?? null;
    const payload = action.type === 'upsertHook' ? cleanThreadPayload(normal, was, threadIds)
      : action.type === 'upsertSession' ? cleanSessionPayload(normal, was, sessionIds())
      : action.type === 'upsertLocation' ? cleanParent(normal, campaign.locations)
      : normal;
    switch (action.type) {
      // Same writers as the chat path, so an imported submodule/scene gets the
      // same parent resolution, sort-order append, and title fallback.
      case 'upsertSubmodule':    await writeSubmodule(payload as Record<string, unknown>, action.payload as Record<string, unknown>); break;
      case 'upsertScene':        await writeScene(payload as Record<string, unknown>, action.payload as Record<string, unknown>); break;
      case 'upsertSession':      await campaign.upsertSession(payload as Parameters<typeof campaign.upsertSession>[0]); break;
      case 'upsertPC':           await campaign.upsertPC(payload as Parameters<typeof campaign.upsertPC>[0]); break;
      case 'upsertNPC':          await campaign.upsertNPC(payload as Parameters<typeof campaign.upsertNPC>[0]); break;
      case 'upsertLocation':     await campaign.upsertLocation(payload as Parameters<typeof campaign.upsertLocation>[0]); break;
      case 'upsertFaction':      await campaign.upsertFaction(payload as Parameters<typeof campaign.upsertFaction>[0]); break;
      case 'upsertHook':         await campaign.upsertHook(payload as Parameters<typeof campaign.upsertHook>[0]); break;
      case 'upsertLore':         await campaign.upsertLore(payload as Parameters<typeof campaign.upsertLore>[0]); break;
      case 'upsertModule':       await campaign.upsertModule(payload as Parameters<typeof campaign.upsertModule>[0]); break;
      case 'upsertRelationship': await campaign.upsertRelationship(payload as Parameters<typeof campaign.upsertRelationship>[0]); break;
      case 'upsertMonsterStatblock': await campaign.upsertMonsterStatblock(payload as Parameters<typeof campaign.upsertMonsterStatblock>[0]); break;
    }
  }

  return {
    title: 'Campaign Assistant',
    subtitle: `Workbench · ${campaign.selectedCampaign?.name ?? 'Campaign'} · sees your whole campaign`,
    scopeNoun: 'campaign',
    scope: 'campaign',
    storageKey: 'ai-chat',
    supportsDocuments: true,
    composerPlaceholder: 'Ask about your campaign, or describe what to build…',
    samples: [
      { glyph: '▣', text: "Prep tonight's session" },
      { glyph: '▸', text: 'Break a module into parts and scenes' },
      { glyph: '↯', text: 'What loose threads should I tie up?' },
      { glyph: '◉', text: 'Recap where we left off last session' },
    ],
    buildSystemPrompt,
    formatContext,
    lookupExisting,
    cardRows,
    pictureRequest,
    applyChatAction,
    applyImportAction,
  };
}

// ── World backend ──────────────────────────────────────────────────────────
//
// The world is the reusable setting bible. Its writable set here is NPCs,
// Locations, and Lore — the narrative worldbuilding entities that already
// exist in the action union and whose world upserts round-trip the fields the
// world views expose. Statblocks, timeline events, factions, and document
// import are deliberately out of scope for this first pass.

const WORLD_TYPES: ReadonlySet<ImportActionType> = new Set(['upsertNPC', 'upsertLocation', 'upsertLore', 'upsertTimelineEvent']);

export function useWorldAssistantBackend(): AssistantBackend {
  const world = useWorld();
  const { activeWorld, npcs, locations, lore, factions, timeline } = world;

  // World data is exposed as reduced view types; re-express the existing record
  // in DB-field vocabulary so diffs and merges speak the same language as the
  // AI's payload (and as the world upsert functions).
  function lookupExisting(type: ImportActionType, id: string | null): Record<string, unknown> | null {
    if (!id) return null;
    if (type === 'upsertNPC') {
      const n = npcs.find(x => x.id === id);
      return n ? { name: n.name, role: n.role, status: n.status, description: n.desc, location: n.location, faction_ids: n.factions } : null;
    }
    if (type === 'upsertLocation') {
      const l = locations.find(x => x.id === id);
      return l ? { name: l.name, location_type: l.type, description: l.desc } : null;
    }
    if (type === 'upsertLore') {
      const e = lore.find(x => x.id === id);
      return e ? { title: e.title, content: e.desc } : null;
    }
    if (type === 'upsertTimelineEvent') {
      const t = timeline.find(x => x.id === id);
      return t ? { title: t.title, description: t.desc, year: t.year, display_date: t.date, event_type: t.type, era: t.era } : null;
    }
    return null;
  }

  function formatContext(): string {
    // Generous so the assistant can see a field in full and revise it in place;
    // a trailing "…" is the signal the prompt uses to know a field is truncated.
    const trunc = (v: string | null | undefined, n = 1500) =>
      v && v.trim() ? (v.trim().length > n ? v.trim().slice(0, n) + '…' : v.trim()) : null;
    const facName = (fid: string) => factions.find(f => f.id === fid)?.name ?? fid;
    return `World: ${activeWorld?.name ?? 'Unnamed World'}${activeWorld?.tagline ? ` — ${activeWorld.tagline}` : ''}

== CURRENT WORLD DATA ==

NPCS (${npcs.length}):
${npcs.map(n => `  ${n.name} (${n.role || '?'}, ${n.status}${n.factions.length ? `, ${n.factions.map(facName).join('/')}` : ''}) [id:${n.id}]${trunc(n.desc) ? `\n    description: "${trunc(n.desc)}"` : ''}`).join('\n') || '  (none)'}

LOCATIONS (${locations.length}):
${locations.map(l => `  ${l.name} — ${l.type || '?'} [id:${l.id}]${trunc(l.desc) ? `\n    description: "${trunc(l.desc)}"` : ''}`).join('\n') || '  (none)'}

LORE ENTRIES (${lore.length}):
${lore.map(e => `  ${e.title} [id:${e.id}]${trunc(e.desc) ? `\n    content: "${trunc(e.desc)}"` : ''}`).join('\n') || '  (none)'}

TIMELINE EVENTS (${timeline.length}):
${[...timeline].sort((a, b) => a.year - b.year).map(t => `  ${t.date || t.year} — ${t.title} (${t.type}${t.era ? `, ${t.era}` : ''}) [id:${t.id}]${trunc(t.desc, 200) ? `\n    ${trunc(t.desc, 200)}` : ''}`).join('\n') || '  (none)'}

FACTIONS (${factions.length}, reference only — you cannot edit factions):
${factions.map(f => `  ${f.name} (${f.type || '?'}) [id:${f.id}]`).join('\n') || '  (none)'}`;
  }

  function buildSystemPrompt(): string {
    return `You are a worldbuilding assistant and creative collaborator for a tabletop RPG setting (the "world" or setting bible). You do two things: you think through ideas WITH the DM — brainstorming, advice, questions about the setting's cast, places, and lore — and you turn the DM's material into world records when that is what they want. This is the setting layer shared across campaigns — do NOT invent campaign-specific things like sessions, player characters, encounters, or plot hooks. Read each message and match your response to what it is actually asking for.

${formatContext()}

== HOW TO RESPOND ==

There are two modes. Decide which one the message calls for before you answer.

CONVERSATION — just talk. When the DM is asking a question, thinking out loud, weighing options, asking for your opinion or advice, or brainstorming before committing to anything, reply in plain prose with NO json block and NO cards. Be a real thinking partner: engage with the idea, offer a few concrete options, push back when something won't work, and ask a clarifying question when the answer would actually change what you'd suggest. Write as much or as little as the conversation deserves. Typical signals: "what do you think", "how should I…", "any ideas for…", "should I…", "help me figure out…", "tell me about…", or anything framed as discussion rather than an instruction to record something.

CHANGES — stage records. When the DM asks you to create, update, delete, or log world data, or hands you notes to capture, respond with 1-2 SHORT sentences saying what you are drafting, then IMMEDIATELY a \`\`\`json code block with an array of actions. In this mode the JSON is mandatory: never describe edits you could make without emitting them, and never say "I can't execute" or "copy/paste". Everything you stage lands in a review tray where the DM picks what to keep and commits it — so propose freely and completely, but say what you are DRAFTING, never that you have saved or changed anything.

When it is genuinely unclear which mode fits, lean toward CONVERSATION: talk it through and offer to draft the records ("want me to add these to the world?") instead of dropping a stack of cards the DM didn't ask for.

== RULES FOR MAKING CHANGES ==

These apply when you are in CHANGES mode.

1. Do everything the DM asked for in one response; a single genuinely-needed clarification is fine, but don't stall a clear request with questions.

2. Keep prose minimal here — the DM sees every change as a card with a full diff. The exceptions are the capture recap below and any brief framing the request calls for. (This terseness is for CHANGES mode only; in CONVERSATION, write freely.)

3. You can ONLY create/update four kinds of world record: NPCs, Locations, Lore entries, and Timeline events. You cannot edit factions, statblocks, or anything campaign-specific (sessions, PCs, encounters, plot hooks). If asked for those, say so briefly and do what you can within these four.

4. When the DM pastes worldbuilding notes, a gazetteer, or any block of prose to log, treat it as source material to mine EXHAUSTIVELY. Sweep the entire text and propose an action for EVERY named NPC, EVERY named place, EVERY lore-worthy fact (a history, artifact, creature, magic, or religion detail), and EVERY datable event it mentions — not just the prominent ones. Notes that name ten places should yield ten locations, not a representative few. Skimming or sampling is a failure mode here: err toward including a minor, briefly-mentioned entity over silently dropping it. Before you finish, re-scan the notes once specifically for (a) proper names you have not yet emitted an action for, and (b) dated or datable historical beats that belong on the timeline. This is a single pass — do everything in this one response; do not wait to be asked again.

== CAPTURE RECAP ==

After the JSON, when you extracted entities from pasted notes, end with a short recap so the DM can catch anything you missed at a glance. This is the one place a brief list is allowed. Keep it to 1-3 lines:
  - A count line by type, e.g. "Captured: 5 NPCs, 4 locations, 2 lore, 1 timeline event."
  - An "Unsure:" note for anything ambiguous — a possible duplicate, or a name that might refer to an existing record. e.g. "Unsure: is "the Sunken City" the same as Old Vharos [existing location]?"
  - A "Left out:" note for anything you deliberately did NOT log and why, e.g. "Left out: an offhand mention of a road, no detail to record."
Omit any of these three lines that do not apply. Skip the recap entirely for single-change requests, questions, or when no prose was mined.

== PLANS ==

When a request spans several distinct pieces of work (fleshing out a region and its inhabitants, seeding a pantheon of lore entries), open with a \`\`\`plan block: a title line, then one "- " step per piece of work (3-6 steps). Then tag each action with "step": <1-based step number>, emitted in step order. Skip the plan block for single-change or question-only responses.

\`\`\`plan
Fleshing out the Drowned Coast
- Draft the harbor town
- Add its harbormaster
- Write the drowning-god lore
\`\`\`

== ACTION FORMAT ==

Every action carries these UI fields alongside its payload:
  "reasoning": one short sentence on why you propose this and, for updates, why you matched this record.
  "confidence": 0 to 1, honest. Above 0.85 = stated plainly. 0.7-0.85 = partly inferred. Below 0.7 = filling a gap, DM should check.
  "step": the plan step number, when you emitted a plan.

To UPDATE an existing record, set "id" to its id from the data above. Omit "id" to create new. Treat an update as a REVISION, not a replacement: include only the fields you are changing, and for a field you do change, fold the new information into the existing text rather than blanking it — keep what is still true and cut only what is now wrong or redundant. Long fields in the data above are TRUNCATED; a value ending in "…" has more you cannot see, so never overwrite such a field (you'd lose the hidden part) — leave it, or record the addition where you can see the full field.

  { "type": "upsertNPC", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "role": "...", "status": "active|deceased|unknown", "description": "...", "location": "..." } }
  { "type": "upsertLocation", "reasoning": "...", "confidence": 0.9, "payload": { "name": "...", "location_type": "continent|city|town|dungeon|landmark", "region": "...", "description": "...", "history": "..." } }
  { "type": "upsertLore", "reasoning": "...", "confidence": 0.9, "payload": { "title": "...", "category": "history|artifact|creature|magic|religion", "content": "..." } }
  { "type": "upsertTimelineEvent", "reasoning": "...", "confidence": 0.9, "payload": { "title": "...", "year": <integer>, "display_date": "e.g. CR 1247", "event_type": "cataclysm|founding|treaty|war|political|magical|custom", "era": "...", "description": "..." } }

A timeline event needs at least a "title" and a numeric "year" (used to order it); "display_date" is the label shown to the DM (default it to the year if none is given), and "era" groups events on the timeline — reuse an era string already present in the world data above when one fits.

Delete: { "type": "deleteNPC", "reasoning": "...", "confidence": 0.9, "id": "<id>", "label": "<name>" } (same for deleteLocation, deleteLore, deleteTimelineEvent)

Before creating ANY record, scan the CURRENT WORLD DATA above for one describing the same thing and reuse its id to update it instead of making a duplicate.`;
  }

  async function upsertWorld(type: ImportActionType, payload: Record<string, unknown>, matchedId: string | null): Promise<void> {
    // Merge the AI's sparse payload onto the existing record (world upserts
    // overwrite every column, so omitted fields would otherwise be nulled).
    const existing = matchedId ? lookupExisting(type, matchedId) : null;
    const merged = normalizeAssistantPayload(type, { ...(existing ?? {}), ...payload });

    if (type === 'upsertNPC') {
      const id = matchedId ?? (await world.createNPC());
      if (!id) throw new Error('Could not create NPC');
      await world.upsertWorldNPC({ ...merged, id } as Parameters<typeof world.upsertWorldNPC>[0]);
    } else if (type === 'upsertLocation') {
      const id = matchedId ?? (await world.createLocation());
      if (!id) throw new Error('Could not create location');
      await world.upsertWorldLocation({ ...merged, id } as Parameters<typeof world.upsertWorldLocation>[0]);
    } else if (type === 'upsertLore') {
      const id = matchedId ?? (await world.createLoreEntry());
      if (!id) throw new Error('Could not create lore entry');
      await world.upsertWorldLore({ ...merged, id } as Parameters<typeof world.upsertWorldLore>[0]);
    } else if (type === 'upsertTimelineEvent') {
      // The import/chat contract speaks DB vocabulary (event_type, display_date,
      // description); the world timeline functions take the reduced view type
      // (type, date, desc). Translate before writing.
      const m = merged as Record<string, unknown>;
      const year = Number(m.year) || 0;
      const view = {
        title: (m.title as string) ?? '',
        desc: (m.description as string) ?? '',
        year,
        date: (m.display_date as string) || String(year),
        type: (m.event_type as WorldTimelineEvent['type']) ?? 'custom',
        era: (m.era as string) ?? '',
      };
      if (matchedId) {
        await world.upsertTimelineEvent({ ...view, id: matchedId });
      } else {
        await world.createTimelineEvent(view);
      }
    } else {
      throw new Error(`The world assistant cannot write ${type}.`);
    }
  }

  async function applyChatAction(action: PendingAction): Promise<void> {
    switch (action.type) {
      case 'upsertNPC':
      case 'upsertLocation':
      case 'upsertLore':
      case 'upsertTimelineEvent': {
        const payload = action.payload as Record<string, unknown>;
        const matchedId = (payload.id as string) ?? null;
        await upsertWorld(action.type, payload, matchedId);
        break;
      }
      case 'deleteNPC':          await world.deleteWorldNPC(action.id); break;
      case 'deleteLocation':     await world.deleteWorldLocation(action.id); break;
      case 'deleteLore':         await world.deleteWorldLore(action.id); break;
      case 'deleteTimelineEvent': await world.deleteTimelineEvent(action.id); break;
      default:
        throw new Error(`The world assistant cannot write ${action.type}.`);
    }
  }

  async function applyImportAction(action: ImportAction): Promise<void> {
    if (!WORLD_TYPES.has(action.type)) {
      throw new Error(`The world assistant cannot write ${action.type}.`);
    }
    await upsertWorld(action.type, action.payload as Record<string, unknown>, action.matched_id);
  }

  return {
    title: 'World Assistant',
    subtitle: `Workbench · ${activeWorld?.name ?? 'World'} · sees your whole setting`,
    scopeNoun: 'world',
    scope: 'world',
    storageKey: 'world-ai-chat',
    supportsDocuments: true,
    composerPlaceholder: 'Ask about your world, or describe what to build…',
    samples: [
      { glyph: '⬡', text: 'Flesh out a new location' },
      { glyph: '◇', text: 'Add an NPC to the world' },
      { glyph: '❖', text: 'Add an event to the timeline' },
    ],
    buildSystemPrompt,
    formatContext,
    lookupExisting,
    applyChatAction,
    applyImportAction,
  };
}
