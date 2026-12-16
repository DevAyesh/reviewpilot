# Decisions and verification
- The offline demo uses fixture review data and the deterministic mock provider. Live credentials are not needed for tests.
- The remote was initially empty; a base commit on main is required before a pull request can be opened. The feature history never writes main.
- Docker was not available on initial inspection; runtime validation is separate from source and unit checks.
