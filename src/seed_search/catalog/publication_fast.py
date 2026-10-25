"""Bounded runner-local reuse of verified publication entry metadata."""
from collections import OrderedDict
import json
from .registry import digest
from .store import AutomationStore

REVISION = 'catalog-publication-entry-v1'


class PublicationStore(AutomationStore):
    """Reuse validation results only while all immutable source bytes still match.

    Stores serialized entry/reference metadata, never decoded observations or rows.
    Each hit checks the original compressed CAS bytes, including dependencies.
    Publication, generation fencing and durable pointer updates remain in the base.
    """
    def __init__(self, root, *, cache_bytes=8 << 20):
        super().__init__(root)
        if type(cache_bytes) is not int or not 0 <= cache_bytes <= 8 << 20:
            raise ValueError('Publication metadata cache must be 0..8MiB')
        self._publication_cache=OrderedDict()
        self._publication_bytes=0
        self._publication_limit=cache_bytes

    def _publication_entry(self,receipt,registry_v3,*,v3):
        key=digest(dict(revision=REVISION,root=str(self.artifacts.root),
            receipt=receipt,registry=registry_v3,v3=v3,validator=self._query_validator_id()))
        encoded=self._publication_cache.get(key)
        if encoded is not None:
            entry,refs=json.loads(encoded)
            try:
                for ref in refs:self.artifacts._read_verified_raw(ref)
            except FileNotFoundError:
                # A pruned projection can be reconstructed by the original builder.
                self._publication_bytes-=len(self._publication_cache.pop(key))
            else:
                self._publication_cache.move_to_end(key)
                return entry
        entry=super()._publication_entry(receipt,registry_v3,v3=v3)
        # The original builder validated this exact source and its extension.
        bundle=self.artifacts.get_json(entry['artifact'])
        refs=[entry['artifact'],*entry['summary_artifacts'].values()]
        if bundle.get('extension_artifact') is not None:refs.append(bundle['extension_artifact'])
        # Also verify newly produced projection references before caching their proof.
        for ref in refs:self.artifacts._read_verified_raw(ref)
        encoded=json.dumps([entry,refs],sort_keys=True,separators=(',',':'),allow_nan=False).encode()
        if len(encoded)<=self._publication_limit:
            while self._publication_cache and (self._publication_bytes+len(encoded)>self._publication_limit or len(self._publication_cache)>=4096):
                _,old=self._publication_cache.popitem(last=False)
                self._publication_bytes-=len(old)
            self._publication_cache[key]=encoded
            self._publication_bytes+=len(encoded)
        return entry
