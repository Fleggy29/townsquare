"use strict";

const assert = require("assert");
const ChatSocketAdapter = require("./chatSocketAdapter");

function socket(playerId, channel) {
  return {
    playerId,
    channel,
    readyState: 1,
    sent: [],
    send(data) { this.sent.push(JSON.parse(data)); },
  };
}

function last(ws, command) {
  return ws.sent.filter(([name]) => name === command).pop();
}

function run() {
  const adapter = new ChatSocketAdapter();
  const host = socket("host", "testgame");
  const alice = socket("__s_alice", "testgame");
  const bob = socket("__s_bob", "testgame");
  const channels = { testgame: [host, alice, bob] };

  adapter.connect(host, channels);
  adapter.connect(alice, channels);
  adapter.connect(bob, channels);

  // Player identity is taken from the WebSocket, never from message payload.
  adapter.handle(alice, "chat:ping", {
    recipientId: "__s_bob", senderId: "host",
  }, channels);
  const bobState = last(bob, "chat:state")[1];
  const ping = bobState.pendingPings[0];
  assert(ping);
  assert.strictEqual(ping.senderId, "__s_alice");

  adapter.handle(bob, "chat:respond", {
    pingId: ping.id, accepted: true,
  }, channels);
  const aliceState = last(alice, "chat:state")[1];
  const conversation = aliceState.conversations[0];
  assert(conversation);

  adapter.handle(alice, "chat:message", {
    conversationId: conversation.id, text: "Hello",
  }, channels);
  assert(last(bob, "chat:message"));
  assert.strictEqual(last(host, "chat:message"), undefined);

  // Night phase clears conversations; player open-room chat is blocked.
  adapter.syncPhase(host, true, channels);
  const sentBefore = alice.sent.length;
  adapter.handle(alice, "chat:message", { text: "This must not be public" }, channels);
  assert.strictEqual(last(alice, "chat:error")[1].message, "Open text chat is disabled at night");
  assert(alice.sent.length > sentBefore);

  // Storyteller can ping a player at night; other players do not receive a roster.
  adapter.handle(host, "chat:ping", { recipientId: "__s_alice" }, channels);
  const privateState = last(alice, "chat:state")[1];
  assert.strictEqual(privateState.participants, undefined);
  assert.strictEqual(privateState.rooms[0].participantIds, undefined);
  assert.strictEqual(last(bob, "chat:state")[1].pendingPings.length, 0);

  // Players who connect before the Storyteller receive state once the host arrives.
  const earlyAdapter = new ChatSocketAdapter();
  const earlyHost = socket("host", "earlygame");
  const earlyPlayer = socket("__s_early", "earlygame");
  const earlyChannels = { earlygame: [earlyHost, earlyPlayer] };
  earlyAdapter.connect(earlyPlayer, earlyChannels);
  earlyAdapter.connect(earlyHost, earlyChannels);
  assert(last(earlyPlayer, "chat:state"));

  console.log("ChatSocketAdapter tests passed");
}

run();
