// Every /api/* request (already past the password lock in ../_middleware.js) goes to the price proxy.
import { handle } from '../../worker/src/proxy.js'

export const onRequest = ({ request }) => handle(request)
