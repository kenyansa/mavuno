# Counties, constituencies and wards

`npm run db:migrate` loads these files. To correct a row, edit it here and run that again.

- **Names, codes, and which place is in which:** [kenya-regions](https://github.com/nicanor-korir/kenya-regions), from the electoral commission's (IEBC) list. MIT licence, below.
- **Ward centres:** worked out from the ward boundaries in [Administrative Wards in Kenya 1450](https://data.humdata.org/dataset/administrative-wards-in-kenya-1450), American Red Cross, 2016, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed: only one point per ward was kept. Where the middle fell outside the ward's shape, a point inside it was used.

The boundary file has no electoral codes, so wards were matched by county, name, and overlap with the constituency. All 1,450 matched one to one. About 15 were renamed between the two sources, such as Mathatani and Muthwani, and were matched mainly by position. Good enough to estimate distances; not a legal boundary.

## kenya-regions licence

MIT License

Copyright (c) 2022-2026 Nicanor Korir

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
