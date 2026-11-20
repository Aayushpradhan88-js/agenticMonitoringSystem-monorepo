// Loaded with `node --import` so the SDK patches http, express and pg before the app imports them.
import { init } from "@dp24x7/sdk/node";

init({
  service: "example-node-express",
  environment: "development",
  release: "0.1.0",
  debug: true,
});
