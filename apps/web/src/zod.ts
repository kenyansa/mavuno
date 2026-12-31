import { z } from 'zod';

// Our content security policy forbids code made from text, which Zod would otherwise try. It decides
// when a schema is made, so this file must be imported before any other.
z.config({ jitless: true });
