function presentUser({ id, email, name, picture }, organizerOf) {
  return { id, email, name, picture: picture || null, organizerOf };
}

module.exports = { presentUser };
