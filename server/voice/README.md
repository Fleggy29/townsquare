# Integrated voice and text chat foundation

This directory contains the server-side room and conversation state machine.

## Implemented in this first slice

- Session-scoped open rooms and private conversations.
- Day player pings with accept/decline and recipient-conversation priority.
- Moving a sender out of their old conversation while preserving its remaining members.
- Storyteller direct-join permissions.
- Night-time Storyteller-to-player requests only.
- Night private conversations are overlays; players stay in shared Town Square.
- Night player views omit participant lists, room membership and private conversations.
- Server-side message-recipient checks.
- Phase changes cancel pings and close private conversations.

## Not connected yet

This domain layer is not yet wired into the existing WebSocket server or Vue
client. It does not stream audio or persist text messages.

Next:
1. Add authenticated WebSocket commands. Derive sender identity from the socket,
   never from a client-supplied sender ID.
2. Add a LiveKit server adapter with short-lived access tokens and server-owned
   room/track permissions.
3. Add the LiveKit browser client and Vue microphone, room, ping and chat controls.
4. Persist messages with conversation-level access checks and retention controls.

## Tests

Run from the repository root:

```sh
node server/voice/voiceManager.test.js
```

No third-party dependencies are required.
