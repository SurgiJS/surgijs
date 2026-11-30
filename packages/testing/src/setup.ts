import { afterEach } from 'vitest';
import { cleanup } from './render';
import { installDomStubs } from './stubs';

installDomStubs();
afterEach(cleanup);
