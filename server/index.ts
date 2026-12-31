import { app } from "./app";

const port = Number(process.env.PORT ?? 3001);

app.listen(port, "0.0.0.0", () => {
  console.log(`TestNest is listening on port ${port}.`);
});
