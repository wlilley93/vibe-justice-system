import Vjs.Book
-- Examples is imported so that `lake build Vjs` compiles the example vectors. Lake builds
-- only what the library root reaches: without this line every vector in Examples.lean was
-- generated, committed and never checked (test/examples.test.ts holds the line in place).
import Vjs.Examples
