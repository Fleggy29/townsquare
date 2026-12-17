"use strict";
const assert = require("assert");
const VoiceManager = require("./voiceManager");

function setup() {
  const manager = new VoiceManager();
  manager.createSession("game-1", "st");
  ["alice", "bob", "charlie", "dave"].forEach((id) =>
    manager.addParticipant("game-1", id, { displayName: id }),
  );
  return manager;
}

(function recipientConversationTakesPriority() {
  const manager = setup();
  const first = manager.requestConversation("game-1", "bob", "charlie");
  const original = manager.respondToPing("game-1", "charlie", first.id, true);
  const second = manager.requestConversation("game-1", "alice", "charlie");
  const joined = manager.respondToPing("game-1", "charlie", second.id, true);
  assert.strictEqual(joined.conversation.id, original.conversation.id);
  assert.deepStrictEqual(joined.conversation.participantIds.sort(), ["alice", "bob", "charlie"]);
})();

(function senderMovesAndRemainingMembersStayTogether() {
  const manager = setup();
  const first = manager.requestConversation("game-1", "alice", "bob");
  const original = manager.respondToPing("game-1", "bob", first.id, true);
  const addDave = manager.requestConversation("game-1", "dave", "bob");
  manager.respondToPing("game-1", "bob", addDave.id, true);
  const second = manager.requestConversation("game-1", "alice", "charlie");
  const moved = manager.respondToPing("game-1", "charlie", second.id, true);
  assert.notStrictEqual(moved.conversation.id, original.conversation.id);
  assert.deepStrictEqual(moved.conversation.participantIds, ["alice", "charlie"]);
  const bobConversation = manager.getState("game-1", "bob").conversations[0];
  assert(bobConversation.participantIds.includes("bob"));
  assert(bobConversation.participantIds.includes("dave"));
})();

(function nightOnlyStorytellerCanPingAndPresenceIsHidden() {
  const manager = setup();
  manager.setPhase("game-1", "st", "night");
  assert.throws(() => manager.requestConversation("game-1", "alice", "bob"), /Only the Storyteller/);
  const ping = manager.requestConversation("game-1", "st", "alice");
  const accepted = manager.respondToPing("game-1", "alice", ping.id, true);
  assert.strictEqual(accepted.conversation.kind, "night-private");
  const bobState = manager.getState("game-1", "bob");
  assert.strictEqual(bobState.participants, undefined);
  assert.strictEqual(bobState.rooms[0].participantIds, undefined);
  assert.strictEqual(bobState.conversations.length, 0);
  assert.strictEqual(manager.getState("game-1", "alice").currentRoomId, "town-square");
})();

(function phaseChangeCancelsPingsAndPrivateConversations() {
  const manager = setup();
  const ping = manager.requestConversation("game-1", "alice", "bob");
  manager.setPhase("game-1", "st", "night");
  assert.throws(() => manager.respondToPing("game-1", "bob", ping.id, true), /no longer available/);
  assert.strictEqual(manager.getState("game-1", "alice").currentConversationId, null);
})();

console.log("VoiceManager tests passed");
