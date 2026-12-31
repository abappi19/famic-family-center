import { setDefaultDrivers } from '.';
import { localFiles } from './files/local-files.driver';
import { passthroughImage } from './image/passthrough-image.driver';
import { envKeys } from './keys/env-keys.driver';
import { memoryKv } from './kv/memory-kv.driver';
import { noPublish } from './publish/none-publish.driver';
import { wakePush } from './push/wake-push.driver';

/** Today's drivers, for whatever an entry leaves out. */
setDefaultDrivers((next, current) => ({
  files: localFiles,
  publish: noPublish,
  kv: memoryKv,
  image: passthroughImage,
  keys: envKeys,
  ...current,
  ...next,
  push: next.push ?? current?.push ?? wakePush(),
}));
