/** The MSW server every test shares (started in vitest.setup.ts). A test adds its handlers with `server.use`. */
import { setupServer } from 'msw/node'

export const server = setupServer()
