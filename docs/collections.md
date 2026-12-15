# MTap world collections

Starting with daily #148, every pin in a completed daily game counts toward its collection, regardless of score. The globe uses the player's best result at each place. Practice and family bonuses stay separate. The three collections count the new entries only.

## Jewish heritage

The 200 new places span 59 countries and territories on six inhabited continents. This is a selection from a worldwide search, not an inventory of every Jewish community. It includes diaspora communities, archaeology, collective farms, museums, synagogues, memorials, artists and centers of learning. A memorial or the site of a lost building refers to a place of historical significance. Inclusion does not imply that a building is still standing or open to visitors.

Research began with the [Wikidata Query Service](https://query.wikidata.org/) and records for synagogues, Jewish cemeteries and quarters, Jewish and Holocaust museums, memorials, kibbutzim, mikvaot and shtetls. A second pass considered named places with connections to Jewish history, including towns, institutions and cultural landmarks. Requiring coordinates and an English-language article favors well-documented sites. Each record in [the catalog](../src/collections.js) includes a Wikidata item ID and the article title used for follow-up reading.

Regional references include [Jewish Heritage Lithuania](https://www.jewish-heritage-lithuania.org/shtetls-and-their-stories/), [Paths of Sepharad](https://www.spain.info/en/discover-spain/sefarad-routes-jewish-quarter-network/), [Kerala’s Muziris museums](https://www.keralatourism.org/muziris/museums/), the [Ghetto Fighters’ House](https://www.gfh.org.il/eng/Founders) and the [National Park Service record of St. Thomas Synagogue](https://npgallery.nps.gov/GetAsset/b3e44825-2cb2-4be6-b9ce-2cc036b5016f/).

## Hiking landmarks

These 100 editorial picks span 43 countries and territories. The selection favors memorable geography, variety across continents and a single recognizable destination. It includes day walks, viewpoints and landmarks on longer treks. Players pin the named point, such as the Bright Angel trailhead or Thorong La, rather than any point on an entire route. The list describes geography and makes no claim about current trail access or conditions.

Inspiration includes Lonely Planet’s [world treks](https://www.lonelyplanet.com/articles/best-treks-in-the-world) and [seasonal hiking selection](https://www.lonelyplanet.com/articles/where-to-hike-when). Coordinates for hiking and heritage places come from [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) (CC0). The international border and coastline approximations used for gameplay come from the game's Natural Earth map.

## Airports

The 50 airports are ranked by **total passenger traffic in calendar 2025**, combining international and domestic passengers. They use the [ACI World rankings](https://aci.aero/resources/busiest-airports-in-the-world/) and the [extended 2025 table](https://en.wikipedia.org/wiki/List_of_busiest_airports_by_passenger_traffic#2025_statistics). Each clue combines the airport’s three-letter IATA code with a geographic hint. The answer shows the rank and passenger count. Airport reference coordinates come from [OurAirports](https://ourairports.com/data/).

Seven airport points fall outside the simplified coastline. A pin within 1.5 km of the airport reference point gets the airport country when the map otherwise returns water. A pin assigned to another country by the map keeps that country.

## Maintaining the collections

- Keep the first 2,079 original locations and the order of these 350 additions fixed. Shared games encode their location indices. Append future batches after all three arrays in [locations.js](../src/locations.js).
- Keep the country value aligned with the map. Supply a stable article title so that photos and articles can be looked up independently of the displayed clue.
- Run `npm test` before publishing. Tests check the historical archive, collection sizes, geography, exact-pin scores, challenge links, collection progress and the 365-puzzle exclusion period.
