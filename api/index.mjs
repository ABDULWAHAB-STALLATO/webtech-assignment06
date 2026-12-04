import {createVercelHandler} from '../src/vercel.mjs';

// Vercel supplies a standard HTTPS Request, preserving the original API path.
// All business logic and server-side session checks remain in the existing API.
export default {fetch:createVercelHandler()};
