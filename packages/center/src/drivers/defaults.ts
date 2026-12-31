import { setDefaultDrivers } from '.';
import { localFiles } from './files/local-files.driver';
import { passthroughImage } from './image/passthrough-image.driver';
import { envKeys } from './keys/env-keys.driver';
import { memoryKv } from './kv/memory-kv.driver';
import { noPublish } from './publish/none-publish.driver';
import { fcmPush } from './push/fcm-push.driver';

/**
 * Today's drivers, for whatever an entry leaves out. Push is built only when not given, so a
 * runtime without famic's Firebase account never reads it.
 */
setDefaultDrivers((next, current) => ({
  files: localFiles,
  publish: noPublish,
  kv: memoryKv,
  image: passthroughImage,
  keys: envKeys,
  ...current,
  ...next,
  push: next.push ?? current?.push ?? fcmPush(),
}));
