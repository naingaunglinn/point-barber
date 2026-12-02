import { Inject } from '@nestjs/common';
import { type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { ErrorCode, RT_MAX_MESSAGE_BYTES } from '@point/shared';
import type { Logger } from 'pino';

import { LOGGER } from '../../../common/logging/logger.js';
import { HandshakeGuard, handshakes } from './handshake.js';
import { RoomPlanner } from './room-plan.js';
import {
  type RealtimeServer,
  type RealtimeSocket,
  SocketIoPublisher,
  sessionHash,
} from './socket-io-publisher.js';

// The Socket.IO gateway (API-RT-01 · ADR-008 · add-realtime-gateway design D6 · D12 · D13). Engine.IO path
// `/rt`, the default namespace, `polling` and `websocket`, no `cors` option (CG-SEC-12 — no CORS), no
// `serveClient`. Two layers are installed in `afterInit`: the handshake guard on the Engine.IO request (cookie,
// Origin, session cap, maintenance) and the Socket.IO middleware at connect (`auth.client`, the rooms from the
// read scope). The server registers no handler for any client event, so a client message changes nothing; a
// packet over `maxHttpBufferSize` closes the connection.
//
// ONE API INSTANCE: see the note on `SocketIoPublisher` — a second instance is the trigger to add an adapter.
@WebSocketGateway({
  path: '/rt',
  serveClient: false,
  maxHttpBufferSize: RT_MAX_MESSAGE_BYTES,
  transports: ['polling', 'websocket'],
})
export class RealtimeGateway implements OnGatewayInit<RealtimeServer> {
  constructor(
    private readonly handshake: HandshakeGuard,
    private readonly planner: RoomPlanner,
    private readonly publisher: SocketIoPublisher,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  afterInit(server: RealtimeServer): void {
    this.publisher.attach(server);
    server.engine.use(this.handshake.middleware());
    server.use((socket, next) => {
      this.accept(socket).then(
        () => {
          next();
        },
        (error: unknown) => {
          next(error instanceof Error ? error : new Error(ErrorCode.INTERNAL_ERROR));
        },
      );
    });
    server.on('connection', (socket) => {
      void this.connected(socket);
    });
  }

  /** The Socket.IO middleware: the `auth.client` check, then the rooms (the room a client asks for is never read). */
  private async accept(socket: RealtimeSocket): Promise<void> {
    const auth: unknown = socket.handshake.auth;
    if (
      typeof auth !== 'object' ||
      auth === null ||
      !('client' in auth) ||
      auth.client !== 'point-app'
    ) {
      throw new Error(ErrorCode.CSRF);
    }
    const handshake = handshakes.get(socket.request);
    if (handshake === undefined) throw new Error(ErrorCode.UNAUTHENTICATED);
    try {
      const rooms = await this.planner.planFor(handshake.user_id, handshake.employee_id);
      socket.data = { ...handshake, rooms };
    } catch (error) {
      this.log.error({ err: error instanceof Error ? error.name : 'unknown' }, 'rt.connect failed');
      throw new Error(ErrorCode.INTERNAL_ERROR);
    }
  }

  private async connected(socket: RealtimeSocket): Promise<void> {
    const session = sessionHash(socket.data.session_id);
    socket.on('disconnect', () => {
      this.publisher.untrack(socket);
      this.log.info({ session, connected_sockets: this.publisher.count }, 'rt.disconnect');
    });
    await socket.join([...socket.data.rooms]);
    // A client that left while its rooms were being joined is not counted.
    if (!socket.connected) return;
    this.publisher.track(socket);
    this.log.info({ session, connected_sockets: this.publisher.count }, 'rt.connect');
  }
}
