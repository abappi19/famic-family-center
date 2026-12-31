/**
 * What `GET <api>/calls/ice-servers` returns: the `iceServers` for an `RTCPeerConnection`, as is.
 * With TURN, the last entry holds a login that stops working `ttl` seconds after it was issued.
 * A center without the route answers 404; the app then uses its built-in STUN entry.
 */
export type IceServer = { urls: string[]; username?: string; credential?: string };

export type IceServers = { iceServers: IceServer[]; ttl: number };
