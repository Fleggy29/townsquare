# Integrated voice and text chat

The server-side conversation state machine and its first WebSocket adapter live
in this directory. The adapter is connected to the existing Town Square socket
server; the Vue client and audio transport are not connected yet.

## Implemented

- Session-scoped open rooms and private conversations.
- Day player pings with accept/decline and recipient-conversation priority.
- Storyteller direct-join permissions.
- Night-time Storyteller-to-player requests only.
- Night private conversations remain overlays on the shared Town Square.
- Night player state omits participant lists, room membership and private conversations.
- Authenticated WebSocket commands. Sender identity is always taken from the
  server's `ws.playerId`, never from a client-supplied sender field.
- Room and conversation membership checks for text messages and history reads.
- In-memory text message history, limited to the latest 100 messages per room
  or conversation and lost when the server restarts.
- Phase changes clear pending requests and active conversations.

## WebSocket commands

Clients send the existing `[command, params]` JSON envelope:

- `chat:getState`
- `chat:createRoom` — Storyteller only; `{ name }`
- `chat:joinRoom` — `{ roomId }`
- `chat:ping` — `{ recipientId }`
- `chat:respond` — `{ pingId, accepted }`
- `chat:storytellerJoin` — Storyteller only; `{ conversationId }`
- `chat:endConversation` — `{ conversationId }`
- `chat:message` — `{ conversationId?, text }`
- `chat:getHistory` — `{ conversationId? }`

Server events include `chat:state`, `chat:message`, `chat:history`, and
`chat:error`. State is sent individually to each socket; do not replace this
with a channel-wide broadcast because night-time presence must remain private.

## Tests

Run from the repository root:

```sh
node server/voice/voiceManager.test.js
node server/voice/chatSocketAdapter.test.js
```

The tests are included in the repository. They have not been executed in the
GitHub editing environment.

## Not implemented yet

- Vue UI for room lists, text chat, notifications and accept/decline.
- LiveKit tokens, audio rooms, microphone controls and private audio routing.
- Persistent message storage, moderation and retention settings.
- Reconciliation of participant display names with claimed seats.
- Production deployment/configuration for the audio service.
