import { isoDay } from "./dates.ts";
import { getGames } from "./data.ts";

type Props = { game?: string; since?: string; error?: string };

export async function Picker({ game = "", since = "", error }: Props) {
  const games = await getGames();
  return (
    <form className="picker" action="/brief">
      <label>
        Game
        <select name="game" defaultValue={game} required>
          <option value="" disabled>Choose a game</option>
          {games.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
        </select>
      </label>
      <label>
        Last played
        <input
          type="date"
          name="since"
          defaultValue={since}
          max={isoDay(new Date())}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "date-error" : undefined}
        />
      </label>
      <button type="submit">Show changes</button>
      {error && <p id="date-error" className="picker-error">{error}</p>}
    </form>
  );
}
